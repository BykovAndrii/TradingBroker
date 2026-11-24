// Applies SQL migrations from prisma/migrations on startup.
//
// It keeps the same bookkeeping table as `prisma migrate deploy` (_prisma_migrations),
// so the Prisma CLI and this function can be used interchangeably. Running it inside
// the app means `docker compose up` needs no extra migration step.

import { readdirSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { sha256 } from "../lib/crypto.js";

export function sqliteFilePath(databaseUrl: string): string {
  return resolve(databaseUrl.replace(/^file:/, ""));
}

export function migrate(databaseUrl: string, migrationsDir = resolve("prisma/migrations")): string[] {
  const file = sqliteFilePath(databaseUrl);
  if (!existsSync(dirname(file))) mkdirSync(dirname(file), { recursive: true });

  const db = new Database(file);
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
      "id" TEXT PRIMARY KEY NOT NULL,
      "checksum" TEXT NOT NULL,
      "finished_at" DATETIME,
      "migration_name" TEXT NOT NULL,
      "logs" TEXT,
      "rolled_back_at" DATETIME,
      "started_at" DATETIME NOT NULL DEFAULT current_timestamp,
      "applied_steps_count" INTEGER UNSIGNED NOT NULL DEFAULT 0
    )`);

    const applied = new Set(
      db.prepare(`SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL`).pluck().all() as string[],
    );

    const pending = readdirSync(migrationsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !applied.has(entry.name))
      .map((entry) => entry.name)
      .sort();

    for (const name of pending) {
      const sql = readFileSync(join(migrationsDir, name, "migration.sql"), "utf8");
      const now = new Date().toISOString();
      db.transaction(() => {
        db.exec(sql);
        db.prepare(
          `INSERT INTO _prisma_migrations (id, checksum, finished_at, migration_name, started_at, applied_steps_count)
           VALUES (?, ?, ?, ?, ?, 1)`,
        ).run(randomUUID(), sha256(sql), now, name, now);
      })();
    }
    return pending;
  } finally {
    db.close();
  }
}
