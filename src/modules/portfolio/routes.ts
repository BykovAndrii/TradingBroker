import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../db/client.js";
import { priceMap } from "../../domain/pricing.js";
import { toMoney } from "../../lib/money.js";
import { RouteGroup } from "../../lib/route.js";
import { Money } from "../../lib/schemas.js";
import { currentUser } from "../../middleware/auth.js";

const percent = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((part / whole) * 10_000) / 100);

export const PositionSchema = z
  .strictObject({
    ticker: z.string().meta({ example: "BYTW" }),
    name: z.string(),
    quantity: z.number().int().meta({ example: 15 }),
    reservedQuantity: z.number().int().meta({ description: "Held by active sell limit orders", example: 0 }),
    availableQuantity: z.number().int().meta({ description: "quantity − reservedQuantity", example: 15 }),
    averagePrice: Money.meta({ example: 143.33 }),
    currentPrice: Money.meta({ example: 152.4 }),
    costBasis: Money.meta({ description: "averagePrice × quantity", example: 2149.95 }),
    marketValue: Money.meta({ description: "currentPrice × quantity", example: 2286 }),
    profit: Money.meta({ description: "marketValue − costBasis (negative = loss)", example: 136.05 }),
    profitPercent: z.number().meta({ description: "profit / costBasis × 100, 2 decimals", example: 6.33 }),
  })
  .meta({ id: "Position" });

export const PortfolioSchema = z
  .strictObject({
    cash: z.strictObject({
      balance: Money,
      reserved: Money.meta({ description: "Held by active buy limit orders" }),
      available: Money.meta({ description: "balance − reserved: what you can spend now" }),
    }),
    positions: z.array(PositionSchema),
    totals: z.strictObject({
      costBasis: Money,
      marketValue: Money,
      profit: Money,
      profitPercent: z.number(),
      equity: Money.meta({ description: "balance + marketValue" }),
    }),
  })
  .meta({ id: "Portfolio" });

export function portfolioRoutes(prefix: string) {
  const routes = new RouteGroup(Router(), prefix);

  routes.add({
    method: "get",
    path: "/portfolio",
    tags: ["Portfolio"],
    summary: "Cash and positions with calculated fields",
    description: "All money fields are calculated in cents and rounded half up to 2 decimals.",
    responses: { 200: { description: "Portfolio", schema: PortfolioSchema } },
    handler: async (req, res) => {
      const auth = currentUser(req);
      const [user, positions, prices] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { id: auth.id } }),
        prisma.position.findMany({ where: { userId: auth.id }, include: { instrument: true } }),
        priceMap(prisma, auth.sandboxId),
      ]);

      let totalCost = 0;
      let totalValue = 0;
      const rows = positions
        .sort((a, b) => a.instrument.ticker.localeCompare(b.instrument.ticker))
        .map((position) => {
          const priceCents = prices.get(position.instrumentId) ?? position.instrument.priceCents;
          const cost = position.avgPriceCents * position.quantity;
          const value = priceCents * position.quantity;
          totalCost += cost;
          totalValue += value;
          return {
            ticker: position.instrument.ticker,
            name: position.instrument.name,
            quantity: position.quantity,
            reservedQuantity: position.reservedQuantity,
            availableQuantity: position.quantity - position.reservedQuantity,
            averagePrice: toMoney(position.avgPriceCents),
            currentPrice: toMoney(priceCents),
            costBasis: toMoney(cost),
            marketValue: toMoney(value),
            profit: toMoney(value - cost),
            profitPercent: percent(value - cost, cost),
          };
        });

      res.json({
        cash: {
          balance: toMoney(user.balanceCents),
          reserved: toMoney(user.reservedCents),
          available: toMoney(user.balanceCents - user.reservedCents),
        },
        positions: rows,
        totals: {
          costBasis: toMoney(totalCost),
          marketValue: toMoney(totalValue),
          profit: toMoney(totalValue - totalCost),
          profitPercent: percent(totalValue - totalCost, totalCost),
          equity: toMoney(user.balanceCents + totalValue),
        },
      });
    },
  });

  return routes.finalize();
}
