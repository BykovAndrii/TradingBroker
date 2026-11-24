// Rate limiting (429 Too Many Requests).
//
// Headers on every limited route:
//   X-RateLimit-Limit      max requests in the window
//   X-RateLimit-Remaining  requests left in the current window
//   X-RateLimit-Reset      when the window resets, Unix time in seconds
//   Retry-After            only on 429: seconds to wait before retrying

import type { Request } from "express";
import { rateLimit, ipKeyGenerator, type RateLimitRequestHandler } from "express-rate-limit";
import { config } from "../config.js";
import { ApiError } from "../lib/errors.js";
import { verifyAccessToken } from "../lib/jwt.js";

// User id from a valid access token, or null (anonymous / bad token)
function userIdFromToken(req: Request): string | null {
  const [scheme, token] = (req.get("authorization") ?? "").split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) return null;
  try {
    return verifyAccessToken(token).sub;
  } catch {
    return null;
  }
}

const ipKey = (req: Request) => `ip:${ipKeyGenerator(req.ip ?? "unknown")}`;
const userOrIpKey = (req: Request) => {
  const userId = userIdFromToken(req);
  return userId ? `user:${userId}` : ipKey(req);
};

function limiter(options: {
  name: string;
  windowMs: number;
  limit: number;
  key: (req: Request) => string;
  skip?: (req: Request) => boolean;
}): RateLimitRequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    legacyHeaders: true, // X-RateLimit-*
    standardHeaders: false,
    keyGenerator: options.key,
    skip: (req) => !config.rateLimitEnabled || (options.skip?.(req) ?? false),
    handler: (req, _res, next) => {
      // express-rate-limit attaches req.rateLimit with the counter state
      const info = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit;
      const resetTime = info?.resetTime?.getTime() ?? Date.now() + options.windowMs;
      const retryAfter = Math.max(1, Math.ceil((resetTime - Date.now()) / 1000));
      next(
        new ApiError(
          429,
          "RATE_LIMITED",
          `Too many requests (${options.name}): limit is ${options.limit} per ${options.windowMs / 1000}s`,
          [{ issue: "rate_limited", message: `Retry after ${retryAfter} seconds` }],
          { "Retry-After": String(retryAfter) },
        ),
      );
    },
  });
}

// Global protection: per IP and per account. Generous: test suites are chatty.
export const ipLimiter = limiter({
  name: "per IP",
  windowMs: 60_000,
  limit: config.rateLimitPerIp,
  key: ipKey,
  skip: (req) => req.path.startsWith("/api/docs") || req.path === "/api/health",
});

export const userLimiter = limiter({
  name: "per account",
  windowMs: 60_000,
  limit: config.rateLimitPerUser,
  key: userOrIpKey,
  skip: (req) => userIdFromToken(req) === null || req.path.startsWith("/api/docs"),
});

// Brute-force protection for POST /auth/login: per IP + email
export const loginLimiter = limiter({
  name: "login attempts",
  windowMs: 60_000,
  limit: 30,
  key: (req) => `${ipKey(req)}:${String(req.body?.email ?? "").toLowerCase()}`,
});

// GET /api/v1/rate-limited: a tiny limit, so 429 is easy to reach in a test
export const DEMO_LIMIT = 5;
export const DEMO_WINDOW_MS = 10_000;
export const demoLimiter = limiter({
  name: "demo endpoint",
  windowMs: DEMO_WINDOW_MS,
  limit: DEMO_LIMIT,
  key: userOrIpKey,
});

// Called by POST /api/test/reset so a test starts with fresh counters
export async function resetRateLimits(userId: number) {
  await Promise.all([userLimiter.resetKey(`user:${userId}`), demoLimiter.resetKey(`user:${userId}`)]);
}
