import { describe, expect, it } from "vitest";
import { buy, call, newUser, seed, sell } from "./helpers.js";

describe("POST /orders: market orders and commission", () => {
  it("201, Location, totals: 10 BYTW @ 152.40 -> commission 7.62", async () => {
    const user = await newUser();
    const res = await buy(user.token, "BYTW", 10);
    expect(res.status).toBe(201);
    expect(res.headers.get("location")).toBe(`/api/v1/orders/${res.body.id}`);
    expect(res.body).toMatchObject({
      ticker: "BYTW", side: "buy", type: "market", status: "filled",
      price: 152.4, amount: 1524, commission: 7.62, total: 1531.62, rejectReason: null,
    });
    expect(res.body.executedAt).not.toBeNull();
  });

  it("minimum commission is 1.00", async () => {
    const user = await newUser();
    const res = await buy(user.token, "GRWH", 1); // 8.90 * 0.5% = 0.0445
    expect(res.body).toMatchObject({ amount: 8.9, commission: 1, total: 9.9 });
  });

  it("commission is rounded half up: 645.00 * 0.5% = 3.225 -> 3.23", async () => {
    const user = await newUser();
    const res = await buy(user.token, "WNDK", 10);
    expect(res.body).toMatchObject({ amount: 645, commission: 3.23 });
  });

  it("sell: total is amount minus commission", async () => {
    const user = await newUser();
    await buy(user.token, "BYTW", 10);
    const res = await sell(user.token, "BYTW", 4);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ side: "sell", status: "filled", amount: 609.6, commission: 3.05, total: 606.55 });
  });
});

describe("POST /orders: validation (400 vs 422)", () => {
  const cases: [string, unknown, number, string][] = [
    ["quantity 0 -> 422", { ticker: "BYTW", side: "buy", quantity: 0 }, 422, "too_small"],
    ["quantity -5 -> 422", { ticker: "BYTW", side: "buy", quantity: -5 }, 422, "too_small"],
    ["quantity 1.5 -> 422", { ticker: "BYTW", side: "buy", quantity: 1.5 }, 422, "not_integer"],
    ["unknown ticker -> 422", { ticker: "NOPE", side: "buy", quantity: 1 }, 422, "unknown_instrument"],
    ["limitPrice with 3 decimals -> 422", { ticker: "BYTW", side: "buy", quantity: 1, limitPrice: 1.005 }, 422, "custom"],
    ["quantity as string -> 400", { ticker: "BYTW", side: "buy", quantity: "1" }, 400, "invalid_type"],
    ["missing side -> 400", { ticker: "BYTW", quantity: 1 }, 400, "required"],
    ["unknown side -> 400", { ticker: "BYTW", side: "hold", quantity: 1 }, 400, "invalid_value"],
  ];
  it.each(cases)("%s", async (_name, body, status, issue) => {
    const user = await newUser();
    const res = await call("POST", "/orders", { token: user.token, body });
    expect(res.status).toBe(status);
    expect(res.body.code).toBe(status === 400 ? "VALIDATION_ERROR" : "UNPROCESSABLE");
    expect(res.body.details[0].issue).toBe(issue);
  });

  it("400 MALFORMED_JSON, 415 for a non-JSON body", async () => {
    const user = await newUser();
    const malformed = await call("POST", "/orders", {
      token: user.token, raw: '{"ticker":', headers: { "Content-Type": "application/json" },
    });
    expect(malformed.status).toBe(400);
    expect(malformed.body.code).toBe("MALFORMED_JSON");

    const text = await call("POST", "/orders", { token: user.token, raw: "ticker=BYTW", headers: { "Content-Type": "text/plain" } });
    expect(text.status).toBe(415);
  });
});

describe("POST /orders: business rules", () => {
  it("rule 2: not enough money -> 201 with status rejected, balance untouched", async () => {
    const user = await newUser();
    const res = await buy(user.token, "SHPC", 100); // 92,500 + commission > 10,000
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: "rejected", rejectReason: "INSUFFICIENT_FUNDS", executedAt: null });
    const zero = await newUser();
    await seed(zero.token, "zero-balance");
    expect((await buy(zero.token, "GRWH", 1)).body.status).toBe("rejected");
  });

  it("rule 3: selling more than the position -> 409 INSUFFICIENT_POSITION", async () => {
    const user = await newUser();
    await buy(user.token, "BYTW", 10);
    const res = await sell(user.token, "BYTW", 11);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "INSUFFICIENT_POSITION", details: [{ field: "quantity" }] });
    expect((await sell(user.token, "QBIT", 1)).status).toBe(409); // no position at all
  });

  it("rule 6: 11th active order -> 409 TOO_MANY_ACTIVE_ORDERS", async () => {
    const user = await newUser();
    const seeded = await seed(user.token, "ten-active-orders");
    expect(seeded.body.state.activeOrders).toBe(10);
    const res = await buy(user.token, "GRWH", 1);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("TOO_MANY_ACTIVE_ORDERS");
  });

  it("limit orders: rest as new when not marketable, fill at market when marketable", async () => {
    const user = await newUser();
    const resting = await buy(user.token, "BYTW", 2, 100); // market 152.40 > limit 100
    expect(resting.body).toMatchObject({ status: "new", type: "limit", limitPrice: 100, price: 100, executedAt: null });

    const marketable = await buy(user.token, "BYTW", 2, 200); // market 152.40 <= 200
    expect(marketable.body).toMatchObject({ status: "filled", limitPrice: 200, price: 152.4 });
  });

  it("resting sell reserves shares: they cannot be sold twice", async () => {
    const user = await newUser();
    await buy(user.token, "BYTW", 10);
    expect((await sell(user.token, "BYTW", 6, 500)).body.status).toBe("new");
    const res = await sell(user.token, "BYTW", 5);
    expect(res.status).toBe(409);
    expect(res.body.details[0].message).toContain("4");
  });

  it("rule 4: average price after buying more (seed with-positions: BYTW 15 @ 143.33)", async () => {
    const user = await newUser();
    await seed(user.token, "with-positions");
    await buy(user.token, "BYTW", 5); // (15*143.33 + 5*152.40) / 20 = 145.5975 -> 145.60
    const page = await call("GET", "/orders?ticker=BYTW&status=filled", { token: user.token });
    expect(page.body.totalItems).toBe(3);
    // position is checked through the portfolio in portfolio.test.ts
  });
});

describe("GET /orders and /orders/{id}", () => {
  it("own order 200, someone else's 403 NOT_OWNER, missing 404, malformed id 400", async () => {
    const owner = await newUser();
    const other = await newUser();
    const order = await buy(owner.token, "GRWH", 1);

    expect((await call("GET", `/orders/${order.body.id}`, { token: owner.token })).status).toBe(200);
    const foreign = await call("GET", `/orders/${order.body.id}`, { token: other.token });
    expect(foreign.status).toBe(403);
    expect(foreign.body.code).toBe("NOT_OWNER");
    const missing = await call("GET", "/orders/999999999", { token: owner.token });
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe("ORDER_NOT_FOUND");
    expect((await call("GET", "/orders/abc", { token: owner.token })).status).toBe(400);
  });

  it("filters by status and period, newest first", async () => {
    const user = await newUser();
    await seed(user.token, "with-positions");
    const all = await call("GET", "/orders", { token: user.token });
    expect(all.body.totalItems).toBe(8);
    const dates = all.body.items.map((o: { createdAt: string }) => o.createdAt);
    expect(dates).toEqual([...dates].sort().reverse());

    const cancelled = await call("GET", "/orders?status=cancelled", { token: user.token });
    expect(cancelled.body.items).toHaveLength(1);

    const today = new Date().toISOString().slice(0, 10);
    const weekAgo = new Date(Date.now() - 7.5 * 864e5).toISOString().slice(0, 10);
    const lastWeek = await call("GET", `/orders?from=${weekAgo}&to=${today}`, { token: user.token });
    expect(lastWeek.body.totalItems).toBe(4); // sell 5d, buy 3d, cancelled 7d, rejected 2d

    const reversed = await call("GET", `/orders?from=${today}&to=${weekAgo}`, { token: user.token });
    expect(reversed.status).toBe(400);
  });
});

describe("POST /orders/{id}/cancel", () => {
  it("cancels a new order; second cancel and cancel of a filled order -> 409", async () => {
    const user = await newUser();
    const resting = await buy(user.token, "BYTW", 1, 100);
    const cancelled = await call("POST", `/orders/${resting.body.id}/cancel`, { token: user.token });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({ status: "cancelled" });
    expect(cancelled.body.cancelledAt).not.toBeNull();

    const again = await call("POST", `/orders/${resting.body.id}/cancel`, { token: user.token });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("ORDER_NOT_CANCELLABLE");

    const filled = await buy(user.token, "GRWH", 1);
    expect((await call("POST", `/orders/${filled.body.id}/cancel`, { token: user.token })).status).toBe(409);
  });

  it("cancel frees the active-order slot", async () => {
    const user = await newUser();
    await seed(user.token, "ten-active-orders");
    const active = await call("GET", "/orders?status=new&size=1", { token: user.token });
    await call("POST", `/orders/${active.body.items[0].id}/cancel`, { token: user.token });
    expect((await buy(user.token, "GRWH", 1)).status).toBe(201);
  });
});
