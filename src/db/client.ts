// Prisma client for SQLite (Prisma 7 talks to SQLite through a driver adapter).

import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient, Prisma } from "../generated/prisma/client.js";
import { config } from "../config.js";
import { sqliteFilePath } from "./migrate.js";

const adapter = new PrismaBetterSqlite3({ url: sqliteFilePath(config.databaseUrl) });

export const prisma = new PrismaClient({ adapter });

export type Tx = Prisma.TransactionClient;

// SQLite pragmas are per connection; the adapter keeps a single connection.
export async function initDatabase() {
  await prisma.$executeRawUnsafe("PRAGMA foreign_keys = ON");
  await prisma.$queryRawUnsafe("PRAGMA journal_mode = WAL");
  await prisma.$queryRawUnsafe("PRAGMA busy_timeout = 5000");
}

// Every state change goes through tx(): one database transaction per operation.
//
// Why this matters for concurrency: SQLite allows one writer at a time and the
// adapter runs interactive transactions one after another. When the check
// ("is there enough to sell?") and the write ("decrease the position") happen
// inside the same transaction, two parallel requests cannot both pass the check:
// the second one starts after the first has committed and sees the new quantity.
export function tx<T>(fn: (db: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(fn, { maxWait: 15_000, timeout: 15_000 });
}
