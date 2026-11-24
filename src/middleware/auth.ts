// Authentication (who are you? -> 401) and authorization (are you allowed? -> 403).

import type { NextFunction, Request, Response } from "express";
import { prisma } from "../db/client.js";
import { verifyAccessToken } from "../lib/jwt.js";
import { forbidden, unauthorized } from "../lib/errors.js";
import type { Role } from "../domain/types.js";

export interface AuthUser {
  id: number;
  email: string;
  role: Role;
  sandboxId: string;
  sessionId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthUser;
    }
  }
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.get("authorization");
  if (!header) throw unauthorized("TOKEN_MISSING", "Authorization header is missing");

  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) {
    throw unauthorized("TOKEN_INVALID", "Authorization header must be: Bearer <token>");
  }

  const payload = verifyAccessToken(token);

  // The signature alone is not enough: the session may have been closed by logout,
  // and the user may have been blocked after the token was issued.
  const session = await prisma.session.findUnique({ where: { id: payload.sid }, include: { user: true } });
  if (!session || session.userId !== Number(payload.sub)) {
    throw unauthorized("TOKEN_INVALID", "Access token does not match any session");
  }
  if (session.revokedAt) throw unauthorized("SESSION_REVOKED", "Session has been closed");
  if (session.user.status === "blocked") throw forbidden("USER_BLOCKED", "User is blocked");

  req.auth = {
    id: session.user.id,
    email: session.user.email,
    role: session.user.role as Role,
    sandboxId: session.user.sandboxId,
    sessionId: session.id,
  };
  next();
}

export function requireRole(role: Role) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.auth?.role !== role) throw forbidden("FORBIDDEN", `This action requires role "${role}"`);
    next();
  };
}

// For handlers that run after authenticate(): req.auth is guaranteed to be set
export function currentUser(req: Request): AuthUser {
  if (!req.auth) throw unauthorized("TOKEN_MISSING", "Authorization header is missing");
  return req.auth;
}
