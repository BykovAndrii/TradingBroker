import type { Tx } from "../db/client.js";
import { DEFAULT_SETTINGS } from "../modules/me/schemas.js";
import type { Role, UserStatus } from "./types.js";

export interface NewUser {
  email: string;
  passwordHash: string;
  name?: string | null;
  role?: Role;
  status?: UserStatus;
  sandboxId: string;
  balanceCents: number;
  isDemo?: boolean;
  createdByUserId?: number;
}

// Creates a user and the "deposit" transaction for the starting balance,
// so the history always adds up: sum(transactions.amount) == balance.
export async function createUser(db: Tx, input: NewUser, depositAt = new Date()) {
  const user = await db.user.create({
    data: {
      email: input.email.toLowerCase(),
      passwordHash: input.passwordHash,
      name: input.name ?? null,
      role: input.role ?? "client",
      status: input.status ?? "active",
      blockedAt: input.status === "blocked" ? new Date() : null,
      sandboxId: input.sandboxId,
      balanceCents: input.balanceCents,
      settings: JSON.stringify(DEFAULT_SETTINGS),
      isDemo: input.isDemo ?? false,
      createdByUserId: input.createdByUserId ?? null,
    },
  });
  if (input.balanceCents > 0) {
    await db.transaction.create({
      data: {
        userId: user.id,
        type: "deposit",
        amountCents: input.balanceCents,
        balanceAfterCents: input.balanceCents,
        description: "Initial deposit",
        createdAt: depositAt,
      },
    });
  }
  return user;
}
