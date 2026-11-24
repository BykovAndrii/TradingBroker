import { randomUUID } from "node:crypto";
import { Router } from "express";
import { config } from "../../config.js";
import { prisma, tx } from "../../db/client.js";
import { createUser } from "../../domain/users.js";
import { hashPassword, verifyPassword } from "../../lib/crypto.js";
import { conflict, forbidden, unauthorized } from "../../lib/errors.js";
import { RouteGroup } from "../../lib/route.js";
import { parseBody } from "../../lib/validation.js";
import { currentUser } from "../../middleware/auth.js";
import { loginLimiter } from "../../middleware/rateLimit.js";
import { AuthResponseSchema, LoginBody, RefreshBody, RegisterBody } from "./schemas.js";
import { createSession, refreshSession, revokeSession } from "./service.js";

// Same work for "no such user" and "wrong password": the response time does not
// tell an attacker whether the email exists.
const DUMMY_HASH = await hashPassword("dummy-password-for-timing");

export function authRoutes(prefix: string) {
  const routes = new RouteGroup(Router(), prefix);

  routes.add({
    method: "post",
    path: "/auth/register",
    tags: ["Auth"],
    summary: "Register a new client",
    description:
      "Open registration. Every new user gets an own sandbox and a starting balance of 10,000.00. Returns tokens right away.",
    auth: "public",
    body: RegisterBody,
    responses: {
      201: {
        description: "Registered",
        schema: AuthResponseSchema,
        headers: { Location: { description: "URL of the profile: /api/v1/me", schema: { type: "string" } } },
      },
    },
    errors: { 409: ["EMAIL_TAKEN"], 422: ["UNPROCESSABLE"] },
    handler: async (req, res) => {
      const body = parseBody(RegisterBody, req);
      const email = body.email.toLowerCase();
      if (await prisma.user.findUnique({ where: { email } })) {
        throw conflict("EMAIL_TAKEN", `User ${email} already exists`, [
          { field: "email", issue: "taken", message: "Email is already registered" },
        ]);
      }
      const passwordHash = await hashPassword(body.password);
      const user = await tx((db) =>
        createUser(db, {
          email,
          passwordHash,
          name: body.name ?? null,
          sandboxId: `sbx_${randomUUID()}`,
          balanceCents: config.initialBalanceCents,
        }),
      ).catch((err: unknown) => {
        // Two parallel registrations with one email: the unique index decides
        if ((err as { code?: string }).code === "P2002") throw conflict("EMAIL_TAKEN", `User ${email} already exists`);
        throw err;
      });
      res.status(201).location(`${prefix}/me`).json(await createSession(user));
    },
  });

  routes.add({
    method: "post",
    path: "/auth/login",
    tags: ["Auth"],
    summary: "Log in with email and password",
    auth: "public",
    body: LoginBody,
    middleware: [loginLimiter],
    responses: { 200: { description: "Logged in", schema: AuthResponseSchema } },
    errors: { 401: ["INVALID_CREDENTIALS"], 403: ["USER_BLOCKED"], 422: ["UNPROCESSABLE"] },
    handler: async (req, res) => {
      const body = parseBody(LoginBody, req);
      const user = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
      const passwordOk = await verifyPassword(body.password, user?.passwordHash ?? DUMMY_HASH);
      if (!user || !passwordOk) throw unauthorized("INVALID_CREDENTIALS", "Wrong email or password");
      // Checked after the password: a blocked status is not revealed to someone without it
      if (user.status === "blocked") throw forbidden("USER_BLOCKED", "User is blocked");
      res.json(await createSession(user));
    },
  });

  routes.add({
    method: "post",
    path: "/auth/refresh",
    tags: ["Auth"],
    summary: "Exchange a refresh token for a new token pair",
    description:
      "Refresh tokens are single-use (rotation): the response contains a new refresh token and the old one stops working.",
    auth: "public",
    body: RefreshBody,
    responses: { 200: { description: "New token pair", schema: AuthResponseSchema } },
    errors: { 401: ["REFRESH_TOKEN_INVALID"], 403: ["USER_BLOCKED"], 422: ["UNPROCESSABLE"] },
    handler: async (req, res) => {
      const body = parseBody(RefreshBody, req);
      res.json(await refreshSession(body.refreshToken));
    },
  });

  routes.add({
    method: "post",
    path: "/auth/logout",
    tags: ["Auth"],
    summary: "Close the current session",
    description: "After logout both the access token and the refresh token of this session stop working.",
    responses: { 204: { description: "Logged out" } },
    handler: async (req, res) => {
      await revokeSession(currentUser(req).sessionId);
      res.status(204).end();
    },
  });

  return routes.finalize();
}
