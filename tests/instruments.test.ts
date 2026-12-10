import { beforeAll, describe, expect, it } from "vitest";
import { call, newUser, type TestUser } from "./helpers.js";

let user: TestUser;
beforeAll(async () => {
  user = await newUser();
});

describe("GET /instruments", () => {
  it("default page: 20 items sorted by ticker, 30 in total", async () => {
    const res = await call("GET", "/instruments", { token: user.token });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, size: 20, totalItems: 30, totalPages: 2 });
    const tickers = res.body.items.map((i: { ticker: string }) => i.ticker);
    expect(tickers).toEqual([...tickers].sort());
  });

  it("sorts by price descending and paginates", async () => {
    const res = await call("GET", "/instruments?sort=-price&size=5&page=1", { token: user.token });
    const prices = res.body.items.map((i: { price: number }) => i.price);
    expect(prices).toEqual([...prices].sort((a, b) => b - a));
    expect(res.body.items[0].ticker).toBe("SHPC");
    expect(res.body.totalPages).toBe(6);
  });

  it("filters by sector and searches by name, case-insensitive", async () => {
    const sector = await call("GET", "/instruments?sector=energy", { token: user.token });
    expect(sector.body.totalItems).toBe(5);
    expect(sector.body.items.every((i: { sector: string }) => i.sector === "energy")).toBe(true);

    const search = await call("GET", "/instruments?q=BADGER", { token: user.token });
    expect(search.body.items.map((i: { ticker: string }) => i.ticker)).toEqual(["BDGR"]);
  });

  it("empty results: no match, page past the end", async () => {
    const none = await call("GET", "/instruments?q=zzzz", { token: user.token });
    expect(none.status).toBe(200);
    expect(none.body).toMatchObject({ items: [], totalItems: 0, totalPages: 0 });

    const past = await call("GET", "/instruments?page=99", { token: user.token });
    expect(past.status).toBe(200);
    expect(past.body.items).toEqual([]);
    expect(past.body.totalItems).toBe(30);
  });

  it("400 for bad query parameters", async () => {
    for (const query of ["page=0", "size=101", "page=abc", "sort=volume", "sector=space"]) {
      const res = await call("GET", `/instruments?${query}`, { token: user.token });
      expect(res.status, query).toBe(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
      expect(res.body.details[0].field).toMatch(/^query\./);
    }
  });

  it("change and changePercent are derived from previousClose", async () => {
    const res = await call("GET", "/instruments/bytw", { token: user.token });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ticker: "BYTW", price: 152.4, previousClose: 150.1, change: 2.3, changePercent: 1.53 });
  });

  it("404 INSTRUMENT_NOT_FOUND, 400 for a malformed ticker", async () => {
    const missing = await call("GET", "/instruments/NOPE", { token: user.token });
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe("INSTRUMENT_NOT_FOUND");

    const malformed = await call("GET", "/instruments/BY-TW", { token: user.token });
    expect(malformed.status).toBe(400);
  });
});

describe("GET /instruments/{ticker}/history", () => {
  it("30 daily points, oldest first, ending with previousClose and the current price", async () => {
    const res = await call("GET", "/instruments/BYTW/history", { token: user.token });
    expect(res.status).toBe(200);
    expect(res.body.ticker).toBe("BYTW");
    const points = res.body.points as { date: string; price: number }[];
    expect(points).toHaveLength(30);
    expect(points.at(-1)).toMatchObject({ date: new Date().toISOString().slice(0, 10), price: 152.4 });
    expect(points.at(-2)?.price).toBe(150.1);
    const dates = points.map((p) => p.date);
    expect(dates).toEqual([...dates].sort());
  });

  it("is deterministic and shorter histories are the tail of longer ones", async () => {
    const first = await call("GET", "/instruments/QBIT/history?days=10", { token: user.token });
    const again = await call("GET", "/instruments/QBIT/history?days=10", { token: user.token });
    const long = await call("GET", "/instruments/QBIT/history?days=60", { token: user.token });
    expect(again.body).toEqual(first.body);
    expect(long.body.points.slice(-10)).toEqual(first.body.points);
  });

  it("400 for days out of range, 404 for an unknown ticker", async () => {
    for (const days of ["1", "91", "abc"]) {
      const res = await call("GET", `/instruments/BYTW/history?days=${days}`, { token: user.token });
      expect(res.status, days).toBe(400);
    }
    const missing = await call("GET", "/instruments/NOPE/history", { token: user.token });
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe("INSTRUMENT_NOT_FOUND");
  });
});
