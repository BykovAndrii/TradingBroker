// Endpoints that exist only to practice interview topics: rate limiting and flaky responses.

import { Router } from "express";
import { z } from "zod";
import { ApiError, badRequest } from "../../lib/errors.js";
import { RouteGroup } from "../../lib/route.js";
import { parseQuery } from "../../lib/validation.js";
import { DEMO_LIMIT, DEMO_WINDOW_MS, demoLimiter } from "../../middleware/rateLimit.js";

const rate = (fallback: number) => z.coerce.number().min(0).max(1).default(fallback);

const FlakyQuery = z.object({
  failureRate: rate(0.3).meta({ description: "Share of responses that fail (0..1), default 0.3" }),
  timeoutRate: rate(0.2).meta({ description: "Share of responses that are very slow (0..1), default 0.2" }),
  delayMs: z.coerce.number().int().min(0).max(60_000).default(10_000).meta({ description: "How slow a slow response is, ms" }),
  failWith: z.enum(["500", "502", "503"]).default("500").meta({ description: "Status of a failure; 503 comes with Retry-After: 1" }),
  key: z.string().min(1).max(100).optional().meta({ description: "Deterministic mode: counts calls with this key" }),
  failTimes: z.coerce.number().int().min(0).max(10).default(2).meta({ description: "With key: the first N calls fail, the next succeed" }),
});

const FlakyResponse = z
  .strictObject({
    ok: z.literal(true),
    mode: z.enum(["random", "deterministic"]),
    attempt: z.number().int().nullable().meta({ description: "Call number for this key (deterministic mode)" }),
    servedAt: z.iso.datetime(),
  })
  .meta({ id: "FlakyResponse" });

// Deterministic mode counters: key -> calls. Forgotten after 10 minutes.
const attempts = new Map<string, { count: number; expires: number }>();
function nextAttempt(key: string): number {
  const now = Date.now();
  for (const [k, v] of attempts) if (v.expires < now) attempts.delete(k);
  const entry = attempts.get(key) ?? { count: 0, expires: now + 10 * 60_000 };
  entry.count += 1;
  attempts.set(key, entry);
  return entry.count;
}

function failure(status: "500" | "502" | "503", why: string) {
  const code = status === "503" ? "SERVICE_UNAVAILABLE" : "INTERNAL_ERROR";
  return new ApiError(Number(status), code, `Flaky endpoint: ${why}`, [], status === "503" ? { "Retry-After": "1" } : {});
}

export function practiceRoutes(prefix: string) {
  const routes = new RouteGroup(Router(), prefix);

  routes.add({
    method: "get",
    path: "/flaky",
    tags: ["Practice"],
    summary: "Unstable endpoint for practicing retries and timeouts",
    description: [
      "**Random mode** (no key): with probability failureRate the response is an error (failWith),",
      "with probability timeoutRate it arrives after delayMs, otherwise 200 at once.",
      "",
      "**Deterministic mode** (`key=<your unique string>`): the first `failTimes` calls with this key fail,",
      "the next ones succeed. Use it to test a retry policy without randomness: `?key=abc&failTimes=2` → 500, 500, 200.",
    ].join("\n"),
    auth: "public",
    query: FlakyQuery,
    responses: { 200: { description: "Success", schema: FlakyResponse } },
    errors: { 500: ["INTERNAL_ERROR"], 503: ["SERVICE_UNAVAILABLE"] },
    handler: async (req, res) => {
      const query = parseQuery(FlakyQuery, req);
      if (query.failureRate + query.timeoutRate > 1) {
        throw badRequest("VALIDATION_ERROR", "failureRate + timeoutRate must not exceed 1", [
          { field: "query.failureRate", issue: "invalid_range", message: "failureRate + timeoutRate > 1" },
        ]);
      }

      if (query.key) {
        const attempt = nextAttempt(query.key);
        if (attempt <= query.failTimes) throw failure(query.failWith, `call ${attempt} of ${query.failTimes} planned failures`);
        return res.json({ ok: true, mode: "deterministic", attempt, servedAt: new Date().toISOString() });
      }

      const roll = Math.random();
      if (roll < query.failureRate) throw failure(query.failWith, "random failure");
      if (roll < query.failureRate + query.timeoutRate) {
        // Slow answer; stop waiting if the client gave up (its timeout fired).
        // Note: res "close" before the response is sent means the connection was dropped.
        const clientGone = await new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => resolve(false), query.delayMs);
          res.on("close", () => {
            clearTimeout(timer);
            resolve(true);
          });
        });
        if (clientGone) return;
      }
      res.json({ ok: true, mode: "random", attempt: null, servedAt: new Date().toISOString() });
    },
  });

  routes.add({
    method: "get",
    path: "/rate-limited",
    tags: ["Practice"],
    summary: `Tiny rate limit: ${DEMO_LIMIT} requests per ${DEMO_WINDOW_MS / 1000} s per account`,
    description: [
      `The ${DEMO_LIMIT + 1}th request inside the window gets **429 RATE_LIMITED** with \`Retry-After\` (seconds).`,
      "Every response has `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` (Unix seconds).",
      "`POST /api/test/reset` clears your counter. The whole API also has generous global limits per account and per IP.",
    ].join(" "),
    middleware: [demoLimiter],
    responses: {
      200: {
        description: "Within the limit",
        schema: z.strictObject({ ok: z.literal(true), limit: z.number().int(), windowSeconds: z.number().int() }),
        headers: {
          "X-RateLimit-Limit": { description: "Requests allowed in the window", schema: { type: "integer" } },
          "X-RateLimit-Remaining": { description: "Requests left", schema: { type: "integer" } },
          "X-RateLimit-Reset": { description: "Window reset time, Unix seconds", schema: { type: "integer" } },
        },
      },
    },
    handler: (_req, res) => {
      res.json({ ok: true, limit: DEMO_LIMIT, windowSeconds: DEMO_WINDOW_MS / 1000 });
    },
  });

  return routes.finalize();
}
