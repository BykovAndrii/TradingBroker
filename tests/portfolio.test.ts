import { describe, expect, it } from "vitest";
import { buy, call, newUser, seed, sell } from "./helpers.js";

describe("GET /portfolio", () => {
  it("empty portfolio: full balance, no positions, zero totals", async () => {
    const user = await newUser();
    const res = await call("GET", "/portfolio", { token: user.token });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      cash: { balance: 10000, reserved: 0, available: 10000 },
      positions: [],
      totals: { costBasis: 0, marketValue: 0, profit: 0, profitPercent: 0, equity: 10000 },
    });
  });

  it("seeded positions: calculated fields add up", async () => {
    const user = await newUser();
    await seed(user.token, "with-positions");
    const { body } = await call("GET", "/portfolio", { token: user.token });
    expect(body.cash.balance).toBe(5553.1);
    expect(body.positions.map((p: { ticker: string }) => p.ticker)).toEqual(["BYTW", "ODSK", "QBIT", "SUNY"]);
    const bytw = body.positions[0];
    expect(bytw).toMatchObject({ quantity: 15, averagePrice: 143.33, currentPrice: 152.4, costBasis: 2149.95, marketValue: 2286, profit: 136.05, profitPercent: 6.33 });
    const odsk = body.positions[1];
    expect(odsk).toMatchObject({ profit: -32, profitPercent: -5.33 }); // a loss is negative
    const sum = (field: string) => Math.round(body.positions.reduce((s: number, p: Record<string, number>) => s + p[field]! * 100, 0)) / 100;
    expect(body.totals.marketValue).toBe(sum("marketValue"));
    expect(body.totals.costBasis).toBe(sum("costBasis"));
    expect(body.totals.equity).toBe(Math.round((body.cash.balance + body.totals.marketValue) * 100) / 100);
  });

  it("rule 4: average price is recalculated on every buy and kept on sell", async () => {
    const user = await newUser();
    await seed(user.token, "with-positions");
    await buy(user.token, "BYTW", 5); // (15 * 143.33 + 5 * 152.40) / 20 = 145.5975 -> 145.60
    let bytw = (await call("GET", "/portfolio", { token: user.token })).body.positions[0];
    expect(bytw).toMatchObject({ quantity: 20, averagePrice: 145.6 });
    await sell(user.token, "BYTW", 8);
    bytw = (await call("GET", "/portfolio", { token: user.token })).body.positions[0];
    expect(bytw).toMatchObject({ quantity: 12, averagePrice: 145.6 });
  });

  it("selling the whole position removes it", async () => {
    const user = await newUser();
    await buy(user.token, "GRWH", 3);
    await sell(user.token, "GRWH", 3);
    expect((await call("GET", "/portfolio", { token: user.token })).body.positions).toEqual([]);
  });

  it("resting orders reserve cash and shares; cancel releases them", async () => {
    const user = await newUser();
    await buy(user.token, "BYTW", 10);
    const restingBuy = await buy(user.token, "QBIT", 2, 100); // 200 + 1.00 commission
    await sell(user.token, "BYTW", 4, 999);
    let p = (await call("GET", "/portfolio", { token: user.token })).body;
    expect(p.cash).toEqual({ balance: 8468.38, reserved: 201, available: 8267.38 });
    expect(p.positions[0]).toMatchObject({ quantity: 10, reservedQuantity: 4, availableQuantity: 6 });

    await call("POST", `/orders/${restingBuy.body.id}/cancel`, { token: user.token });
    p = (await call("GET", "/portfolio", { token: user.token })).body;
    expect(p.cash.reserved).toBe(0);
  });
});
