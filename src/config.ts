// All settings come from environment variables, with defaults that work
// for local development. See .env.example for the full list.

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value)) throw new Error(`Env ${name} must be an integer, got "${raw}"`);
  return value;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  return ["1", "true", "yes", "on"].includes(raw.toLowerCase());
}

const isProduction = process.env.NODE_ENV === "production";

export const config = {
  port: int("PORT", 3000),
  databaseUrl: process.env.DATABASE_URL ?? "file:./data/app.db",
  // Public base URL, used in OpenAPI "servers" and in JSON Schema $id
  publicUrl: process.env.PUBLIC_URL ?? "",

  jwtSecret: process.env.JWT_SECRET ?? "dev-only-secret-change-me",
  accessTokenTtlSec: int("ACCESS_TOKEN_TTL_SEC", 15 * 60),
  refreshTokenTtlSec: int("REFRESH_TOKEN_TTL_SEC", 7 * 24 * 60 * 60),

  // "local": POST /api/test/reset?scope=all is allowed (full database reset).
  // "public": only per-user and per-sandbox resets.
  appMode: (process.env.APP_MODE ?? (isProduction ? "public" : "local")) as "local" | "public",

  // Behind Fly.io / Render / Railway the client IP comes from X-Forwarded-For
  trustProxy: int("TRUST_PROXY", 0),

  // Global protection limits (per account and per IP), requests per minute.
  // Generous on purpose: automated test suites send many requests.
  rateLimitPerUser: int("RATE_LIMIT_PER_USER", 600),
  rateLimitPerIp: int("RATE_LIMIT_PER_IP", 1200),
  rateLimitEnabled: bool("RATE_LIMIT_ENABLED", true),

  // Uploads
  maxUploadBytes: int("MAX_UPLOAD_BYTES", 1024 * 1024),
  maxDocumentsPerUser: int("MAX_DOCUMENTS_PER_USER", 20),

  // POST /orders/bulk: default processing time of a job
  bulkJobDelayMs: int("BULK_JOB_DELAY_MS", 3000),

  initialBalanceCents: int("INITIAL_BALANCE_CENTS", 10_000_00),

  logRequests: bool("LOG_REQUESTS", !process.env.VITEST),
};

if (isProduction && config.jwtSecret === "dev-only-secret-change-me") {
  throw new Error("JWT_SECRET must be set in production");
}
