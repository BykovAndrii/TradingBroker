// Service endpoints for test automation: reset and seed.
// They live outside the versioned API (/api/test/...) and are not part of the product.

import { Router } from "express";
import { z } from "zod";
import { config } from "../../config.js";
import { prisma, tx } from "../../db/client.js";
import { forbidden } from "../../lib/errors.js";
import { signExpiredAccessToken } from "../../lib/jwt.js";
import { toMoney } from "../../lib/money.js";
import { RouteGroup } from "../../lib/route.js";
import { Money } from "../../lib/schemas.js";
import { parseQuery } from "../../lib/validation.js";
import { currentUser } from "../../middleware/auth.js";
import { resetRateLimits } from "../../middleware/rateLimit.js";
import { deleteEverything, ensureReferenceData } from "../../seed/demo.js";
import { SCENARIOS, resetSandbox, resetUserData, runScenario, type Scenario } from "../../seed/scenarios.js";

const ResetQuery = z.object({
  scope: z
    .enum(["user", "sandbox", "all"])
    .default("user")
    .meta({
      description:
        "user: only your data. sandbox: every account of your sandbox, admin price changes, seeded accounts. all: whole database (APP_MODE=local only)",
    }),
});

const SeedQuery = z.object({
  scenario: z.enum(Object.keys(SCENARIOS) as [Scenario, ...Scenario[]]).meta({
    description: Object.entries(SCENARIOS)
      .map(([name, text]) => `\`${name}\` — ${text}`)
      .join("<br>"),
  }),
});

const StateSchema = z
  .strictObject({
    balance: Money,
    reserved: Money,
    positions: z.number().int(),
    activeOrders: z.number().int(),
  })
  .meta({ id: "TestUserState" });

const ResetResultSchema = z
  .strictObject({ scope: z.enum(["user", "sandbox", "all"]), message: z.string(), state: StateSchema.nullable() })
  .meta({ id: "ResetResult" });

const SeedResultSchema = z
  .strictObject({
    scenario: z.string(),
    description: z.string(),
    state: StateSchema,
    account: z
      .strictObject({
        id: z.number().int(),
        email: z.string(),
        password: z.string(),
        role: z.enum(["client", "admin"]),
        status: z.enum(["active", "blocked"]),
      })
      .optional()
      .meta({ description: "Only for blocked-user and admin-user scenarios" }),
  })
  .meta({ id: "SeedResult" });

async function userState(userId: number) {
  const [user, positions, activeOrders] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    prisma.position.count({ where: { userId } }),
    prisma.order.count({ where: { userId, status: "new" } }),
  ]);
  return { balance: toMoney(user.balanceCents), reserved: toMoney(user.reservedCents), positions, activeOrders };
}

export function testingRoutes(prefix: string) {
  const routes = new RouteGroup(Router(), prefix);

  routes.add({
    method: "post",
    path: "/reset",
    tags: ["Test support"],
    summary: "Reset test data",
    description:
      "Default scope `user` resets only the caller: balance back to 10,000.00, positions, orders, history, documents, jobs, idempotency keys, settings and rate-limit counters. Shared reference data is not touched. Your token keeps working.",
    query: ResetQuery,
    responses: { 200: { description: "Data reset", schema: ResetResultSchema } },
    errors: { 403: ["FULL_RESET_DISABLED"] },
    handler: async (req, res) => {
      const { scope } = parseQuery(ResetQuery, req);
      const user = currentUser(req);

      if (scope === "all") {
        if (config.appMode !== "local") throw forbidden("FULL_RESET_DISABLED", "Full reset is disabled on this server");
        await tx(async (db) => {
          await deleteEverything(db);
          await ensureReferenceData(db);
        });
        return res.json({ scope, message: "Database recreated. All tokens are invalid now: log in again.", state: null });
      }

      if (scope === "sandbox") {
        const members = await tx((db) => resetSandbox(db, user.sandboxId));
        await resetRateLimits(user.id);
        return res.json({ scope, message: `Sandbox reset: ${members} account(s)`, state: await userState(user.id) });
      }

      await tx((db) => resetUserData(db, user.id));
      await resetRateLimits(user.id);
      res.json({ scope, message: "Your data has been reset", state: await userState(user.id) });
    },
  });

  routes.add({
    method: "post",
    path: "/seed",
    tags: ["Test support"],
    summary: "Put your account into a known state",
    description: "Runs in well under a second. Scenarios that change your data reset it first.",
    query: SeedQuery,
    responses: { 200: { description: "Scenario applied", schema: SeedResultSchema } },
    handler: async (req, res) => {
      const { scenario } = parseQuery(SeedQuery, req);
      const user = currentUser(req);
      const extra = await tx((db) => runScenario(db, user, scenario));
      await resetRateLimits(user.id);
      res.json({ scenario, description: SCENARIOS[scenario], state: await userState(user.id), ...extra });
    },
  });

  routes.add({
    method: "post",
    path: "/expired-token",
    tags: ["Test support"],
    summary: "Get an already expired access token for your session",
    description: "Correctly signed, but exp is in the past: any protected endpoint must answer 401 TOKEN_EXPIRED.",
    responses: {
      200: {
        description: "Expired token",
        schema: z.strictObject({ accessToken: z.string() }).meta({ id: "ExpiredToken" }),
      },
    },
    handler: (req, res) => {
      const user = currentUser(req);
      res.json({ accessToken: signExpiredAccessToken({ sub: String(user.id), sid: user.sessionId, role: user.role }) });
    },
  });

  return routes.finalize();
}
