import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../db/client.js";
import { instrumentView, priceMap, type InstrumentView } from "../../domain/pricing.js";
import { SECTORS } from "../../domain/types.js";
import { notFound } from "../../lib/errors.js";
import { RouteGroup } from "../../lib/route.js";
import { Money, pageOf, paginate, PaginationQuery } from "../../lib/schemas.js";
import { parseParams, parseQuery } from "../../lib/validation.js";
import { currentUser } from "../../middleware/auth.js";

export const InstrumentSchema = z
  .strictObject({
    ticker: z.string().meta({ example: "BYTW" }),
    name: z.string().meta({ example: "Bytewell Systems" }),
    sector: z.enum(SECTORS),
    description: z.string(),
    price: Money.meta({ description: "Current price (in your sandbox)", example: 152.4 }),
    previousClose: Money.meta({ example: 150.1 }),
    change: Money.meta({ description: "price - previousClose", example: 2.3 }),
    changePercent: z.number().meta({ description: "Change in percent, 2 decimals", example: 1.53 }),
  })
  .meta({ id: "Instrument" });

export const InstrumentPageSchema = pageOf(InstrumentSchema, "InstrumentPage");

const SORT_FIELDS = ["ticker", "name", "sector", "price", "changePercent"] as const;
const SORT_VALUES = SORT_FIELDS.flatMap((field) => [field, `-${field}`]) as [string, ...string[]];

const ListQuery = PaginationQuery.extend({
  sort: z
    .enum(SORT_VALUES)
    .default("ticker")
    .meta({ description: "Field to sort by; prefix with - for descending: -price" }),
  sector: z.enum(SECTORS).optional(),
  q: z.string().trim().min(1).max(50).optional().meta({ description: "Search in ticker and name, case-insensitive" }),
});

const TickerParams = z.object({
  ticker: z.string().regex(/^[A-Za-z]{1,10}$/, "ticker must be 1-10 latin letters").meta({ example: "BYTW" }),
});

function compare(a: InstrumentView, b: InstrumentView, field: (typeof SORT_FIELDS)[number]): number {
  const left = a[field];
  const right = b[field];
  return typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right));
}

export function instrumentRoutes(prefix: string) {
  const routes = new RouteGroup(Router(), prefix);

  routes.add({
    method: "get",
    path: "/instruments",
    tags: ["Instruments"],
    summary: "List instruments with pagination, sorting, sector filter and search",
    description:
      "A page past the end returns 200 with an empty items array. Search that matches nothing returns an empty page too.",
    query: ListQuery,
    responses: { 200: { description: "Page of instruments", schema: InstrumentPageSchema } },
    handler: async (req, res) => {
      const query = parseQuery(ListQuery, req);
      const [instruments, prices] = await Promise.all([
        prisma.instrument.findMany(),
        priceMap(prisma, currentUser(req).sandboxId),
      ]);

      // 30 rows: filtering and sorting in memory is simpler than SQL and uses sandbox prices
      const needle = query.q?.toLowerCase();
      const desc = query.sort.startsWith("-");
      const field = query.sort.replace(/^-/, "") as (typeof SORT_FIELDS)[number];

      const filtered = instruments
        .map((instrument) => instrumentView(instrument, prices.get(instrument.id) ?? instrument.priceCents))
        .filter((view) => !query.sector || view.sector === query.sector)
        .filter((view) => !needle || view.ticker.toLowerCase().includes(needle) || view.name.toLowerCase().includes(needle))
        .sort((a, b) => (desc ? -1 : 1) * compare(a, b, field) || a.ticker.localeCompare(b.ticker));

      const start = (query.page - 1) * query.size;
      res.json(paginate(filtered.slice(start, start + query.size), filtered.length, query));
    },
  });

  routes.add({
    method: "get",
    path: "/instruments/{ticker}",
    tags: ["Instruments"],
    summary: "Get one instrument by ticker (case-insensitive)",
    params: TickerParams,
    responses: { 200: { description: "Instrument", schema: InstrumentSchema } },
    errors: { 404: ["INSTRUMENT_NOT_FOUND"] },
    handler: async (req, res) => {
      const { ticker } = parseParams(TickerParams, req);
      const instrument = await prisma.instrument.findUnique({ where: { ticker: ticker.toUpperCase() } });
      if (!instrument) throw notFound("INSTRUMENT_NOT_FOUND", `Instrument ${ticker.toUpperCase()} not found`);
      const prices = await priceMap(prisma, currentUser(req).sandboxId);
      res.json(instrumentView(instrument, prices.get(instrument.id) ?? instrument.priceCents));
    },
  });

  return routes.finalize();
}
