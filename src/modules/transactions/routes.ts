import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../db/client.js";
import { TRANSACTION_TYPES } from "../../domain/types.js";
import { toCsv } from "../../lib/csv.js";
import { toMoney } from "../../lib/money.js";
import { RouteGroup } from "../../lib/route.js";
import { DateTime, Money, pageOf, paginate, PaginationQuery, PeriodQuery, periodToRange, skipTake } from "../../lib/schemas.js";
import { parseQuery } from "../../lib/validation.js";
import { currentUser } from "../../middleware/auth.js";
import type { Transaction } from "../../generated/prisma/client.js";

export const TransactionSchema = z
  .strictObject({
    id: z.number().int(),
    type: z.enum(TRANSACTION_TYPES),
    amount: Money.meta({ description: "Signed: + money in, − money out", example: -1524 }),
    balanceAfter: Money.meta({ example: 8476 }),
    description: z.string().meta({ example: "Buy 10 BYTW @ 152.40 (order #17)" }),
    orderId: z.number().int().nullable(),
    createdAt: DateTime,
  })
  .meta({ id: "Transaction" });

export const TransactionPageSchema = pageOf(TransactionSchema, "TransactionPage");

const FilterQuery = PeriodQuery.extend({ type: z.enum(TRANSACTION_TYPES).optional() });
const ListQuery = PaginationQuery.extend(FilterQuery.shape).extend({
  sort: z.enum(["createdAt", "-createdAt"]).default("-createdAt"),
});

const view = (t: Transaction) => ({
  id: t.id,
  type: t.type as (typeof TRANSACTION_TYPES)[number],
  amount: toMoney(t.amountCents),
  balanceAfter: toMoney(t.balanceAfterCents),
  description: t.description,
  orderId: t.orderId,
  createdAt: t.createdAt.toISOString(),
});

function whereFor(userId: number, query: z.output<typeof FilterQuery>) {
  const createdAt = periodToRange(query.from, query.to);
  return { userId, ...(query.type ? { type: query.type } : {}), ...(createdAt ? { createdAt } : {}) };
}

export function transactionRoutes(prefix: string) {
  const routes = new RouteGroup(Router(), prefix);

  routes.add({
    method: "get",
    path: "/transactions",
    tags: ["Transactions"],
    summary: "Account history with period and type filters",
    description: "Sum of all amounts equals the current balance.",
    query: ListQuery,
    responses: { 200: { description: "Page of transactions", schema: TransactionPageSchema } },
    handler: async (req, res) => {
      const query = parseQuery(ListQuery, req);
      const where = whereFor(currentUser(req).id, query);
      const direction = query.sort === "createdAt" ? "asc" : "desc";
      const [items, total] = await Promise.all([
        prisma.transaction.findMany({ where, orderBy: [{ createdAt: direction }, { id: direction }], ...skipTake(query) }),
        prisma.transaction.count({ where }),
      ]);
      res.json(paginate(items.map(view), total, query));
    },
  });

  routes.add({
    method: "get",
    path: "/transactions/export",
    tags: ["Transactions"],
    summary: "Download the history as CSV (oldest first)",
    description:
      "Same filters as the list, no pagination. `Content-Type: text/csv`, `Content-Disposition: attachment; filename=...`. Columns: id, date, type, amount, balance_after, description, order_id.",
    query: FilterQuery,
    produces: ["text/csv"],
    responses: {
      200: {
        description: "CSV file",
        contentType: "text/csv",
        headers: {
          "Content-Disposition": { description: 'attachment; filename="transactions_YYYY-MM-DD.csv"', schema: { type: "string" } },
        },
      },
    },
    handler: async (req, res) => {
      const query = parseQuery(FilterQuery, req);
      const items = await prisma.transaction.findMany({
        where: whereFor(currentUser(req).id, query),
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      const csv = toCsv(
        ["id", "date", "type", "amount", "balance_after", "description", "order_id"],
        items.map((t) => [
          t.id,
          t.createdAt.toISOString(),
          t.type,
          toMoney(t.amountCents).toFixed(2),
          toMoney(t.balanceAfterCents).toFixed(2),
          t.description,
          t.orderId,
        ]),
      );
      const filename = `transactions_${new Date().toISOString().slice(0, 10)}.csv`;
      res.type("text/csv; charset=utf-8").attachment(filename).send(csv);
    },
  });

  return routes.finalize();
}
