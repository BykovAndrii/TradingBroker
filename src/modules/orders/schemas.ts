import { z } from "zod";
import { ORDER_SIDES, ORDER_STATUSES, ORDER_TYPES, REJECT_REASONS } from "../../domain/types.js";
import type { PlaceOrderInput } from "../../domain/orders.js";
import { hasAtMostTwoDecimals, toCents } from "../../lib/money.js";
import { DateTime, Money, pageOf, PaginationQuery, PeriodQuery } from "../../lib/schemas.js";

export const CreateOrderBody = z
  .object({
    ticker: z.string().min(1).max(10).meta({ example: "BYTW" }),
    side: z.enum(ORDER_SIDES),
    quantity: z.number().int().positive().max(1_000_000).meta({ description: "Whole number > 0", example: 10 }),
    limitPrice: z
      .number()
      .positive()
      .max(1_000_000)
      .refine(hasAtMostTwoDecimals, "limitPrice must have at most 2 decimal places")
      .nullable()
      .optional()
      .meta({ description: "Omit (or null) for a market order. With it the order is a limit order." }),
  })
  .meta({ id: "CreateOrderRequest", example: { ticker: "BYTW", side: "buy", quantity: 10 } });

export type CreateOrderInput = z.output<typeof CreateOrderBody>;

// API input (money as a number) -> domain input (money in cents)
export const toPlaceInput = (body: CreateOrderInput): PlaceOrderInput => ({
  ticker: body.ticker,
  side: body.side,
  quantity: body.quantity,
  ...(body.limitPrice != null ? { limitPriceCents: toCents(body.limitPrice) } : {}),
});

export const OrderSchema = z
  .strictObject({
    id: z.number().int().meta({ example: 17 }),
    ticker: z.string().meta({ example: "BYTW" }),
    side: z.enum(ORDER_SIDES),
    type: z.enum(ORDER_TYPES),
    quantity: z.number().int().meta({ example: 10 }),
    limitPrice: Money.nullable(),
    price: Money.meta({
      description: "filled: execution price; new: limit price; rejected: price that was checked",
      example: 152.4,
    }),
    amount: Money.meta({ description: "price × quantity", example: 1524 }),
    commission: Money.meta({ description: "0.5% of amount, min 1.00", example: 7.62 }),
    total: Money.meta({ description: "buy: amount + commission; sell: amount − commission", example: 1531.62 }),
    status: z.enum(ORDER_STATUSES),
    rejectReason: z.enum(REJECT_REASONS).nullable(),
    createdAt: DateTime,
    updatedAt: DateTime,
    executedAt: DateTime.nullable(),
    cancelledAt: DateTime.nullable(),
  })
  .meta({ id: "Order" });

export const OrderPageSchema = pageOf(OrderSchema, "OrderPage");

export const ListOrdersQuery = PaginationQuery.extend(PeriodQuery.shape).extend({
  status: z.enum(ORDER_STATUSES).optional(),
  side: z.enum(ORDER_SIDES).optional(),
  ticker: z.string().min(1).max(10).optional(),
  sort: z.enum(["createdAt", "-createdAt"]).default("-createdAt").meta({ description: "Default: newest first" }),
});

export const OrderIdParams = z.object({
  id: z.coerce.number().int().positive().max(2_147_483_647).meta({ example: 17 }),
});

export const BulkOrdersBody = z
  .object({
    orders: z.array(CreateOrderBody).min(1).max(20).meta({ description: "1..20 orders, processed in this order" }),
  })
  .meta({ id: "BulkOrdersRequest" });

export const BulkQuery = z.object({
  delayMs: z.coerce
    .number()
    .int()
    .min(0)
    .max(30_000)
    .optional()
    .meta({ description: "How long the job takes, ms (0..30000). Default 3000" }),
});
