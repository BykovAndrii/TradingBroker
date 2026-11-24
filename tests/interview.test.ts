// "Interview" topics: idempotency, 429, 202 + polling, flaky endpoint, concurrency.

import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { API, buy, call, newUser, seed } from "./helpers.js";

const order = { ticker: "GRWH", side: "buy", quantity: 1 };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("Idempotency-Key on POST /orders", () => {
  it("repeat with the same key returns the same order and creates no duplicate", async () => {
    const user = await newUser();
    const headers = { "Idempotency-Key": randomUUID() };
    const first = await call("POST", "/orders", { token: user.token, body: order, headers });
    const second = await call("POST", "/orders", { token: user.token, body: order, headers });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.headers.get("idempotent-replayed")).toBe("false");
    expect(second.headers.get("idempotent-replayed")).toBe("true");
    expect(second.body).toEqual(first.body);
    expect(second.headers.get("location")).toBe(first.headers.get("location"));
    expect((await call("GET", "/orders", { token: user.token })).body.totalItems).toBe(1);
  });

  it("parallel requests with one key still create one order", async () => {
    const user = await newUser();
    const headers = { "Idempotency-Key": randomUUID() };
    const results = await Promise.all(
      Array.from({ length: 5 }, () => call("POST", "/orders", { token: user.token, body: order, headers })),
    );
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect((await call("GET", "/orders", { token: user.token })).body.totalItems).toBe(1);
  });

  it("same key with a different body -> 422 IDEMPOTENCY_KEY_REUSED; without a key every request is new", async () => {
    const user = await newUser();
    const headers = { "Idempotency-Key": randomUUID() };
    await call("POST", "/orders", { token: user.token, body: order, headers });
    const reused = await call("POST", "/orders", { token: user.token, body: { ...order, quantity: 2 }, headers });
    expect(reused.status).toBe(422);
    expect(reused.body.code).toBe("IDEMPOTENCY_KEY_REUSED");

    await call("POST", "/orders", { token: user.token, body: order });
    await call("POST", "/orders", { token: user.token, body: order });
    expect((await call("GET", "/orders", { token: user.token })).body.totalItems).toBe(3);
  });

  it("keys are per user; a failed request is not stored; a bad key is 400", async () => {
    const a = await newUser();
    const b = await newUser();
    const headers = { "Idempotency-Key": "shared-key-1" };
    const fromA = await call("POST", "/orders", { token: a.token, body: order, headers });
    const fromB = await call("POST", "/orders", { token: b.token, body: order, headers });
    expect(fromB.headers.get("idempotent-replayed")).toBe("false");
    expect(fromB.body.id).not.toBe(fromA.body.id);

    const sellHeaders = { "Idempotency-Key": randomUUID() };
    const sellBody = { ticker: "GRWH", side: "sell", quantity: 5 };
    expect((await call("POST", "/orders", { token: a.token, body: sellBody, headers: sellHeaders })).status).toBe(409);
    await buy(a.token, "GRWH", 10);
    expect((await call("POST", "/orders", { token: a.token, body: sellBody, headers: sellHeaders })).status).toBe(201);

    const bad = await call("POST", "/orders", { token: a.token, body: order, headers: { "Idempotency-Key": "has space" } });
    expect(bad.status).toBe(400);
    expect(bad.body.details[0].field).toBe("header.Idempotency-Key");
  });
});

describe("429 Too Many Requests", () => {
  it("6th request in the window -> 429 with Retry-After; headers count down", async () => {
    const user = await newUser();
    const remaining: (string | null)[] = [];
    for (let i = 0; i < 5; i++) {
      const res = await call("GET", "/rate-limited", { token: user.token });
      expect(res.status).toBe(200);
      expect(res.headers.get("x-ratelimit-limit")).toBe("5");
      remaining.push(res.headers.get("x-ratelimit-remaining"));
    }
    expect(remaining).toEqual(["4", "3", "2", "1", "0"]);

    const limited = await call("GET", "/rate-limited", { token: user.token });
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe("RATE_LIMITED");
    const retryAfter = Number(limited.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(10);
    expect(Number(limited.headers.get("x-ratelimit-reset"))).toBeGreaterThan(Date.now() / 1000);

    await call("POST", "/api/test/reset", { token: user.token });
    expect((await call("GET", "/rate-limited", { token: user.token })).status).toBe(200);
  });

  it("limits are per account", async () => {
    const a = await newUser();
    const b = await newUser();
    for (let i = 0; i < 6; i++) await call("GET", "/rate-limited", { token: a.token });
    expect((await call("GET", "/rate-limited", { token: b.token })).status).toBe(200);
  });
});

describe("202 Accepted + polling: POST /orders/bulk", () => {
  it("pending -> done; Location points to the job; per-order errors are in results", async () => {
    const user = await newUser();
    const res = await call("POST", "/orders/bulk?delayMs=1000", {
      token: user.token,
      body: {
        orders: [
          { ticker: "GRWH", side: "buy", quantity: 2 },
          { ticker: "GRWH", side: "sell", quantity: 50 },
          { ticker: "BYTW", side: "buy", quantity: 1 },
        ],
      },
    });
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ status: "pending", progress: { processed: 0, total: 3 }, results: null });
    const location = res.headers.get("location")!;
    expect(location).toBe(`/api/v1/jobs/${res.body.id}`);

    let job = res.body;
    const statuses = new Set<string>();
    for (let i = 0; i < 30 && job.status === "pending"; i++) {
      await sleep(200);
      const poll = await call("GET", location, { token: user.token });
      expect(poll.status).toBe(200);
      if (poll.body.status === "pending") expect(poll.headers.get("retry-after")).toBe("1");
      job = poll.body;
      statuses.add(job.status);
    }
    expect(statuses).toContain("pending");
    expect(job.status).toBe("done");
    expect(job.finishedAt).not.toBeNull();
    expect(job.results.map((r: { status: string }) => r.status)).toEqual(["created", "failed", "created"]);
    expect(job.results[1].error.code).toBe("INSUFFICIENT_POSITION");
    expect((await call("GET", "/orders", { token: user.token })).body.totalItems).toBe(2);
  });

  it("validation is synchronous; someone else's job is 403, unknown 404, malformed id 400", async () => {
    const user = await newUser();
    const bad = await call("POST", "/orders/bulk", { token: user.token, body: { orders: [{ ticker: "GRWH", side: "buy", quantity: 0 }] } });
    expect(bad.status).toBe(422);
    expect(bad.body.details[0].field).toBe("orders.0.quantity");
    expect((await call("POST", "/orders/bulk", { token: user.token, body: { orders: [] } })).status).toBe(422);

    const job = await call("POST", "/orders/bulk?delayMs=0", { token: user.token, body: { orders: [order] } });
    const other = await newUser();
    expect((await call("GET", `/jobs/${job.body.id}`, { token: other.token })).status).toBe(403);
    expect((await call("GET", `/jobs/${randomUUID()}`, { token: user.token })).status).toBe(404);
    expect((await call("GET", "/jobs/123", { token: user.token })).status).toBe(400);
  });
});

describe("flaky endpoint", () => {
  it("deterministic mode: failTimes failures, then success", async () => {
    const key = randomUUID();
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await call("GET", `/flaky?key=${key}&failTimes=2`)).status);
    expect(statuses).toEqual([500, 500, 200, 200]);
  });

  it("503 carries Retry-After; slow responses can be cut by a client timeout", async () => {
    const res = await call("GET", `/flaky?key=${randomUUID()}&failTimes=1&failWith=503`);
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("1");

    const started = Date.now();
    const slow = fetch(`${API}/flaky?failureRate=0&timeoutRate=1&delayMs=5000`, { signal: AbortSignal.timeout(500) });
    await expect(slow).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("random mode honours the rates", async () => {
    expect((await call("GET", "/flaky?failureRate=1&timeoutRate=0")).status).toBe(500);
    expect((await call("GET", "/flaky?failureRate=0&timeoutRate=0")).status).toBe(200);
    expect((await call("GET", "/flaky?failureRate=0.7&timeoutRate=0.7")).status).toBe(400);
  });
});

describe("concurrency", () => {
  it("two parallel sells of the whole position: one 201, one 409", async () => {
    const user = await newUser();
    await buy(user.token, "BYTW", 10);
    const sellAll = () => call("POST", "/orders", { token: user.token, body: { ticker: "BYTW", side: "sell", quantity: 10 } });
    const statuses = (await Promise.all([sellAll(), sellAll()])).map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409]);
    expect((await call("GET", "/portfolio", { token: user.token })).body.positions).toEqual([]);
  });

  it("parallel buys cannot spend the same money twice", async () => {
    const user = await newUser();
    // each needs 6,086.53 of 10,000
    const buyBig = () => buy(user.token, "QBIT", 19);
    const results = await Promise.all([buyBig(), buyBig(), buyBig()]);
    expect(results.map((r) => r.body.status).sort()).toEqual(["filled", "rejected", "rejected"]);
    const cash = (await call("GET", "/portfolio", { token: user.token })).body.cash;
    expect(cash.balance).toBeGreaterThan(0);
  });

  it("ten parallel orders on top of nine active ones: exactly one gets in", async () => {
    const user = await newUser();
    await seed(user.token, "ten-active-orders");
    const active = await call("GET", "/orders?status=new&size=1", { token: user.token });
    await call("POST", `/orders/${active.body.items[0].id}/cancel`, { token: user.token });
    const results = await Promise.all(Array.from({ length: 10 }, () => buy(user.token, "GRWH", 1, 1)));
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(9);
  });
});
