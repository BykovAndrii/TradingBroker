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
