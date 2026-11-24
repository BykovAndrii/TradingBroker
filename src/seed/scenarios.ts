// POST /api/test/reset and POST /api/test/seed?scenario=...
// Everything here touches only the caller's data (or the caller's sandbox).

import { randomBytes } from "node:crypto";
import { config } from "../config.js";
import type { Tx } from "../db/client.js";
import { fill, type Trader } from "../domain/orders.js";
import { tradeTotals } from "../domain/rules.js";
import { createUser } from "../domain/users.js";
import { DEFAULT_SETTINGS } from "../modules/me/schemas.js";
import { DEMO_PASSWORD, demoPasswordHash } from "./demo.js";

export const SCENARIOS = {
  "empty-portfolio": "Balance 10,000.00, no positions, no orders",
  "with-positions": "4 positions bought over the last 25 days, plus a cancelled and a rejected order",
  "zero-balance": "Balance 0.00, no positions: every buy is rejected with INSUFFICIENT_FUNDS",
  "ten-active-orders": "10 resting limit buy orders: the next order gets 409 TOO_MANY_ACTIVE_ORDERS",
  "blocked-user": "Creates a separate blocked user in your sandbox and returns its credentials (your data is not touched)",
  "admin-user": "Creates a separate admin in your sandbox and returns its credentials (your data is not touched)",
} as const;

export type Scenario = keyof typeof SCENARIOS;

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

// Wipes the user's trading data and gives back the starting balance
export async function resetUserData(db: Tx, userId: number, balanceCents = config.initialBalanceCents) {
  await db.idempotencyKey.deleteMany({ where: { userId } });
  await db.job.deleteMany({ where: { userId } });
  await db.document.deleteMany({ where: { userId } });
  await db.transaction.deleteMany({ where: { userId } });
  await db.order.deleteMany({ where: { userId } });
  await db.position.deleteMany({ where: { userId } });
  await db.user.update({
    where: { id: userId },
    data: { balanceCents, reservedCents: 0, settings: JSON.stringify(DEFAULT_SETTINGS) },
  });
  if (balanceCents > 0) {
    await db.transaction.create({
      data: {
        userId,
        type: "deposit",
        amountCents: balanceCents,
        balanceAfterCents: balanceCents,
        description: "Initial deposit",
        createdAt: daysAgo(30),
      },
    });
  }
}

// Resets every member of the sandbox, removes accounts created by seed scenarios
// and admin price changes. Used by POST /api/test/reset?scope=sandbox
export async function resetSandbox(db: Tx, sandboxId: string) {
  await db.user.deleteMany({ where: { sandboxId, createdByUserId: { not: null } } });
  await db.priceOverride.deleteMany({ where: { sandboxId } });
  const members = await db.user.findMany({ where: { sandboxId } });
  for (const member of members) {
    await resetUserData(db, member.id);
    await db.user.update({ where: { id: member.id }, data: { status: "active", blockedAt: null } });
  }
  return members.length;
}

// An order that was filled in the past at a given price
async function historicFill(db: Tx, trader: Trader, ticker: string, side: "buy" | "sell", quantity: number, price: number, days: number) {
  const instrument = await db.instrument.findUniqueOrThrow({ where: { ticker } });
  const priceCents = Math.round(price * 100);
  const totals = tradeTotals(side, quantity, priceCents);
  const at = daysAgo(days);
  const order = await db.order.create({
    data: {
      userId: trader.id,
      instrumentId: instrument.id,
      side,
      type: "market",
      quantity,
      priceCents,
      amountCents: totals.amount,
      commissionCents: totals.commission,
      status: "new",
      createdAt: at,
    },
    include: { instrument: true },
  });
  return fill(db, order, priceCents, { now: at });
}

async function createAccount(db: Tx, owner: { id: number; sandboxId: string }, role: "client" | "admin", status: "active" | "blocked") {
  const email = `${role === "admin" ? "admin" : status}.${randomBytes(4).toString("hex")}@sandbox.local`;
  const user = await createUser(db, {
    email,
    passwordHash: await demoPasswordHash(),
    name: `${status === "blocked" ? "Blocked" : "Sandbox"} ${role}`,
    role,
    status,
    sandboxId: owner.sandboxId,
    balanceCents: config.initialBalanceCents,
    createdByUserId: owner.id,
  });
  return { id: user.id, email, password: DEMO_PASSWORD, role, status };
}

export async function runScenario(db: Tx, user: { id: number; sandboxId: string }, scenario: Scenario) {
  switch (scenario) {
    case "empty-portfolio":
      await resetUserData(db, user.id);
      return {};

    case "zero-balance":
      await resetUserData(db, user.id, 0);
      return {};

    case "with-positions": {
      await resetUserData(db, user.id);
      await historicFill(db, user, "BYTW", "buy", 10, 140.0, 25);
      await historicFill(db, user, "QBIT", "buy", 3, 300.0, 20);
      await historicFill(db, user, "SUNY", "buy", 50, 25.0, 15);
      await historicFill(db, user, "BYTW", "buy", 5, 150.0, 10); // avg becomes 143.33
      await historicFill(db, user, "SUNY", "sell", 20, 24.0, 5);
      await historicFill(db, user, "ODSK", "buy", 40, 15.0, 3);
      const instrument = await db.instrument.findUniqueOrThrow({ where: { ticker: "NRDL" } });
      const cancelled = tradeTotals("buy", 2, 500_00);
      await db.order.create({
        data: {
          userId: user.id, instrumentId: instrument.id, side: "buy", type: "limit", quantity: 2,
          limitPriceCents: 500_00, priceCents: 500_00, amountCents: cancelled.amount, commissionCents: cancelled.commission,
          status: "cancelled", createdAt: daysAgo(7), cancelledAt: daysAgo(6),
        },
      });
      const rejected = tradeTotals("buy", 100, instrument.priceCents);
      await db.order.create({
        data: {
          userId: user.id, instrumentId: instrument.id, side: "buy", type: "market", quantity: 100,
          priceCents: instrument.priceCents, amountCents: rejected.amount, commissionCents: rejected.commission,
          status: "rejected", rejectReason: "INSUFFICIENT_FUNDS", createdAt: daysAgo(2),
        },
      });
      return {};
    }

    case "ten-active-orders": {
      await resetUserData(db, user.id);
      const instruments = await db.instrument.findMany({ orderBy: { ticker: "asc" }, take: 10 });
      let reserved = 0;
      for (const [index, instrument] of instruments.entries()) {
        // Half of the current base price: far below the market, so they keep resting
        const limit = Math.max(100, Math.round(instrument.priceCents / 2));
        const totals = tradeTotals("buy", 1, limit);
        reserved += totals.total;
        await db.order.create({
          data: {
            userId: user.id, instrumentId: instrument.id, side: "buy", type: "limit", quantity: 1,
            limitPriceCents: limit, priceCents: limit, amountCents: totals.amount, commissionCents: totals.commission,
            reservedCents: totals.total, status: "new", createdAt: daysAgo(10 - index),
          },
        });
      }
      await db.user.update({ where: { id: user.id }, data: { reservedCents: reserved } });
      return {};
    }

    case "blocked-user":
      return { account: await createAccount(db, user, "client", "blocked") };

    case "admin-user":
      return { account: await createAccount(db, user, "admin", "active") };
  }
}
