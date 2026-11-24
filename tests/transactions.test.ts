import { describe, expect, it } from "vitest";
import { buy, call, newUser, seed } from "./helpers.js";

describe("GET /transactions", () => {
  it("history adds up: sum of amounts equals the balance, balanceAfter chains", async () => {
    const user = await newUser();
    await seed(user.token, "with-positions");
    await buy(user.token, "GRWH", 2);
    const { body } = await call("GET", "/transactions?size=100&sort=createdAt", { token: user.token });
    const portfolio = (await call("GET", "/portfolio", { token: user.token })).body;
    const sumCents = body.items.reduce((s: number, t: { amount: number }) => s + Math.round(t.amount * 100), 0);
    expect(sumCents / 100).toBe(portfolio.cash.balance);
    expect(body.items.at(-1).balanceAfter).toBe(portfolio.cash.balance);
    expect(body.items[0]).toMatchObject({ type: "deposit", amount: 10000 });
  });

  it("filters by type and period, paginates", async () => {
    const user = await newUser();
    await seed(user.token, "with-positions");
    const commissions = await call("GET", "/transactions?type=commission", { token: user.token });
    expect(commissions.body.totalItems).toBe(6);
    expect(commissions.body.items.every((t: { amount: number }) => t.amount < 0)).toBe(true);

    const since = new Date(Date.now() - 4 * 864e5).toISOString();
    const recent = await call("GET", `/transactions?from=${encodeURIComponent(since)}`, { token: user.token });
    expect(recent.body.totalItems).toBe(2); // ODSK buy + its commission, 3 days ago

    const page = await call("GET", "/transactions?size=5&page=3", { token: user.token });
    expect(page.body).toMatchObject({ page: 3, size: 5, totalItems: 13, totalPages: 3 });
    expect(page.body.items).toHaveLength(3);

    expect((await call("GET", "/transactions?from=yesterday", { token: user.token })).status).toBe(400);
  });
});

describe("GET /transactions/export", () => {
  it("CSV with Content-Disposition, header row and one line per transaction", async () => {
    const user = await newUser();
    await seed(user.token, "with-positions");
    const res = await call("GET", "/transactions/export", { token: user.token });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="?transactions_\d{4}-\d{2}-\d{2}\.csv"?$/);
    const lines = res.text.trimEnd().split("\r\n");
    expect(lines[0]).toBe("id,date,type,amount,balance_after,description,order_id");
    expect(lines).toHaveLength(14);
    expect(lines[1]).toMatch(/,deposit,10000\.00,10000\.00,Initial deposit,$/);
  });

  it("filters apply; empty export has only the header; Accept: application/json -> 406", async () => {
    const user = await newUser();
    await seed(user.token, "with-positions");
    const buys = await call("GET", "/transactions/export?type=buy", { token: user.token });
    expect(buys.text.trimEnd().split("\r\n")).toHaveLength(6);

    const empty = await call("GET", "/transactions/export?from=2000-01-01&to=2000-01-02", { token: user.token });
    expect(empty.text).toBe("id,date,type,amount,balance_after,description,order_id\r\n");

    const json = await call("GET", "/transactions/export", { token: user.token, headers: { Accept: "application/json" } });
    expect(json.status).toBe(406);
  });
});
