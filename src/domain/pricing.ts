// Current price of an instrument as seen from a sandbox.
// An admin can change a price inside own sandbox (PriceOverride); everyone else
// keeps the base price from the Instrument table.

import type { Tx } from "../db/client.js";
import { prisma } from "../db/client.js";
import type { Instrument } from "../generated/prisma/client.js";
import { toMoney } from "../lib/money.js";

type Db = Tx | typeof prisma;

export async function priceMap(db: Db, sandboxId: string): Promise<Map<number, number>> {
  const overrides = await db.priceOverride.findMany({ where: { sandboxId } });
  return new Map(overrides.map((o) => [o.instrumentId, o.priceCents]));
}

export async function currentPriceCents(db: Db, sandboxId: string, instrument: Instrument): Promise<number> {
  const override = await db.priceOverride.findUnique({
    where: { sandboxId_instrumentId: { sandboxId, instrumentId: instrument.id } },
  });
  return override?.priceCents ?? instrument.priceCents;
}

export function instrumentView(instrument: Instrument, priceCents: number) {
  const changeCents = priceCents - instrument.previousCloseCents;
  return {
    ticker: instrument.ticker,
    name: instrument.name,
    sector: instrument.sector,
    description: instrument.description,
    price: toMoney(priceCents),
    previousClose: toMoney(instrument.previousCloseCents),
    change: toMoney(changeCents),
    // percent with 2 decimals: 2.33 means +2.33%
    changePercent: Math.round((changeCents / instrument.previousCloseCents) * 10_000) / 100,
  };
}

export type InstrumentView = ReturnType<typeof instrumentView>;

// Made-up daily closing prices for the chart on the instrument page.
// Deterministic: a ticker always gives the same curve (seeded by the ticker, not by the date).
// The last point is today's current price, the one before it is previousClose;
// older points walk back from previousClose by at most ±2.5% a day.
export function priceHistory(instrument: Instrument, priceCents: number, days: number, today = new Date()) {
  const random = seededRandom(instrument.ticker);
  const cents: number[] = [priceCents, instrument.previousCloseCents];
  while (cents.length < days) {
    const dailyChange = (random() - 0.5) * 0.05;
    cents.push(Math.max(1, Math.round(cents[cents.length - 1]! / (1 + dailyChange))));
  }
  const day = (offset: number) => {
    const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset));
    return date.toISOString().slice(0, 10);
  };
  return cents
    .slice(0, days)
    .map((value, offset) => ({ date: day(offset), price: toMoney(value) }))
    .reverse();
}

// mulberry32: tiny seeded pseudo-random generator, good enough for a fake chart
function seededRandom(seedText: string) {
  let seed = [...seedText].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 2654435761), 1);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
