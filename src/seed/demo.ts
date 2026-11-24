// Data that must always exist: instruments and the two demo accounts.

import { config } from "../config.js";
import type { Tx } from "../db/client.js";
import { createUser } from "../domain/users.js";
import { hashPassword } from "../lib/crypto.js";
import { INSTRUMENTS } from "./instruments.js";

export const DEMO_PASSWORD = "Password1!";
export const DEMO_SANDBOX = "demo";
export const DEMO_ACCOUNTS = [
  { email: "client@test.local", role: "client", name: "Test Client" },
  { email: "admin@test.local", role: "admin", name: "Test Admin" },
] as const;

// Hashing takes ~50 ms; seed scenarios reuse one hash to stay well under a second
let demoHash: Promise<string> | undefined;
export const demoPasswordHash = () => (demoHash ??= hashPassword(DEMO_PASSWORD));

export async function ensureReferenceData(db: Tx) {
  if ((await db.instrument.count()) === 0) {
    await db.instrument.createMany({ data: INSTRUMENTS });
  }
  const passwordHash = await demoPasswordHash();
  for (const account of DEMO_ACCOUNTS) {
    if (!(await db.user.findUnique({ where: { email: account.email } }))) {
      await createUser(db, {
        ...account,
        passwordHash,
        sandboxId: DEMO_SANDBOX,
        balanceCents: config.initialBalanceCents,
        isDemo: true,
      });
    }
  }
}

export async function deleteEverything(db: Tx) {
  await db.priceOverride.deleteMany();
  await db.idempotencyKey.deleteMany();
  await db.job.deleteMany();
  await db.document.deleteMany();
  await db.transaction.deleteMany();
  await db.order.deleteMany();
  await db.position.deleteMany();
  await db.session.deleteMany();
  await db.user.deleteMany();
  await db.instrument.deleteMany();
}
