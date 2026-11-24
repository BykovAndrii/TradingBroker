// Admin endpoints. An admin sees and changes only own sandbox:
// users of the same sandbox and instrument prices inside it.

import { Router } from "express";
import { z } from "zod";
import { prisma, tx } from "../../db/client.js";
import { matchLimitOrders } from "../../domain/orders.js";
import { instrumentView } from "../../domain/pricing.js";
import { ROLES, USER_STATUSES } from "../../domain/types.js";
import type { User } from "../../generated/prisma/client.js";
import { conflict, notFound } from "../../lib/errors.js";
import { hasAtMostTwoDecimals, toCents, toMoney } from "../../lib/money.js";
import { RouteGroup } from "../../lib/route.js";
import { DateTime, Money, pageOf, paginate, PaginationQuery, skipTake } from "../../lib/schemas.js";
import { parseBody, parseParams, parseQuery } from "../../lib/validation.js";
import { currentUser } from "../../middleware/auth.js";
import { InstrumentSchema } from "../instruments/routes.js";
import { revokeAllSessions } from "../auth/service.js";

export const AdminUserSchema = z
  .strictObject({
    id: z.number().int(),
    email: z.string(),
    name: z.string().nullable(),
    role: z.enum(ROLES),
    status: z.enum(USER_STATUSES),
    balance: Money,
    createdAt: DateTime,
    blockedAt: DateTime.nullable(),
  })
  .meta({ id: "AdminUser" });

export const AdminUserPageSchema = pageOf(AdminUserSchema, "AdminUserPage");

const ListQuery = PaginationQuery.extend({
  role: z.enum(ROLES).optional(),
  status: z.enum(USER_STATUSES).optional(),
  q: z.string().trim().min(1).max(100).optional().meta({ description: "Search in email, case-insensitive" }),
});
const IdParams = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });
const TickerParams = z.object({ ticker: z.string().regex(/^[A-Za-z]{1,10}$/) });
const PriceBody = z.object({
  price: z
    .number()
    .min(1)
    .max(1_000_000)
    .refine(hasAtMostTwoDecimals, "price must have at most 2 decimal places")
    .meta({ description: "New price, 1.00 .. 1,000,000.00", example: 140 }),
});
const PriceChangeSchema = z
  .strictObject({
    instrument: InstrumentSchema,
    filledOrders: z.array(z.number().int()).meta({ description: "Ids of resting limit orders filled by this change" }),
  })
  .meta({ id: "PriceChange" });

const view = (u: User) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role as (typeof ROLES)[number],
  status: u.status as (typeof USER_STATUSES)[number],
  balance: toMoney(u.balanceCents),
  createdAt: u.createdAt.toISOString(),
  blockedAt: u.blockedAt?.toISOString() ?? null,
});

// Users of another sandbox are a 404 for this admin: they are not visible at all
async function sandboxUser(sandboxId: string, id: number) {
  const user = await prisma.user.findFirst({ where: { id, sandboxId } });
  if (!user) throw notFound("USER_NOT_FOUND", `User ${id} not found`);
  return user;
}

export function adminRoutes(prefix: string) {
  const routes = new RouteGroup(Router(), prefix);

  routes.add({
    method: "get",
    path: "/admin/users",
    tags: ["Admin"],
    summary: "Users of your sandbox (admin only)",
    auth: "admin",
    query: ListQuery,
    responses: { 200: { description: "Page of users", schema: AdminUserPageSchema } },
    handler: async (req, res) => {
      const query = parseQuery(ListQuery, req);
      const where = {
        sandboxId: currentUser(req).sandboxId,
        ...(query.role ? { role: query.role } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.q ? { email: { contains: query.q.toLowerCase() } } : {}),
      };
      const [users, total] = await Promise.all([
        prisma.user.findMany({ where, orderBy: { id: "asc" }, ...skipTake(query) }),
        prisma.user.count({ where }),
      ]);
      res.json(paginate(users.map(view), total, query));
    },
  });

  routes.add({
    method: "get",
    path: "/admin/users/{id}",
    tags: ["Admin"],
    summary: "One user of your sandbox",
    auth: "admin",
    params: IdParams,
    responses: { 200: { description: "User", schema: AdminUserSchema } },
    errors: { 404: ["USER_NOT_FOUND"] },
    handler: async (req, res) => {
      const { id } = parseParams(IdParams, req);
      res.json(view(await sandboxUser(currentUser(req).sandboxId, id)));
    },
  });

  routes.add({
    method: "post",
    path: "/admin/users/{id}/block",
    tags: ["Admin"],
    summary: "Block a client",
    description:
      "Idempotent: blocking an already blocked user returns 200 with the same state. All sessions of the user are closed; next requests with old tokens get 401, a new login gets 403 USER_BLOCKED.",
    auth: "admin",
    params: IdParams,
    responses: { 200: { description: "Blocked user", schema: AdminUserSchema } },
    errors: { 404: ["USER_NOT_FOUND"], 409: ["CANNOT_BLOCK_ADMIN"] },
    handler: async (req, res) => {
      const { id } = parseParams(IdParams, req);
      const target = await sandboxUser(currentUser(req).sandboxId, id);
      if (target.role === "admin") throw conflict("CANNOT_BLOCK_ADMIN", "Administrators cannot be blocked");
      if (target.status === "blocked") return res.json(view(target));
      const updated = await tx(async (db) => {
        await revokeAllSessions(db, id);
        return db.user.update({ where: { id }, data: { status: "blocked", blockedAt: new Date() } });
      });
      res.json(view(updated));
    },
  });

  routes.add({
    method: "post",
    path: "/admin/users/{id}/unblock",
    tags: ["Admin"],
    summary: "Unblock a user (idempotent)",
    auth: "admin",
    params: IdParams,
    responses: { 200: { description: "Active user", schema: AdminUserSchema } },
    errors: { 404: ["USER_NOT_FOUND"] },
    handler: async (req, res) => {
      const { id } = parseParams(IdParams, req);
      const target = await sandboxUser(currentUser(req).sandboxId, id);
      if (target.status === "active") return res.json(view(target));
      const updated = await tx((db) => db.user.update({ where: { id }, data: { status: "active", blockedAt: null } }));
      res.json(view(updated));
    },
  });

  routes.add({
    method: "patch",
    path: "/admin/instruments/{ticker}",
    tags: ["Admin"],
    summary: "Change the price of an instrument in your sandbox",
    description:
      "Other sandboxes keep their prices. Resting limit orders in your sandbox that become marketable are filled at the new price; their ids are returned in filledOrders.",
    auth: "admin",
    params: TickerParams,
    body: PriceBody,
    responses: { 200: { description: "New price and filled orders", schema: PriceChangeSchema } },
    errors: { 404: ["INSTRUMENT_NOT_FOUND"], 422: ["UNPROCESSABLE"] },
    handler: async (req, res) => {
      const { ticker } = parseParams(TickerParams, req);
      const { price } = parseBody(PriceBody, req);
      const { sandboxId } = currentUser(req);
      const priceCents = toCents(price);
      const result = await tx(async (db) => {
        const instrument = await db.instrument.findUnique({ where: { ticker: ticker.toUpperCase() } });
        if (!instrument) throw notFound("INSTRUMENT_NOT_FOUND", `Instrument ${ticker.toUpperCase()} not found`);
        await db.priceOverride.upsert({
          where: { sandboxId_instrumentId: { sandboxId, instrumentId: instrument.id } },
          create: { sandboxId, instrumentId: instrument.id, priceCents },
          update: { priceCents },
        });
        const filledOrders = await matchLimitOrders(db, sandboxId, instrument.id, priceCents);
        return { instrument: instrumentView(instrument, priceCents), filledOrders };
      });
      res.json(result);
    },
  });

  return routes.finalize();
}
