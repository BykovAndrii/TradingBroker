// Order lifecycle: place -> (filled | new | rejected), new -> (filled | cancelled).
// All functions take a transaction client `db`: the caller wraps them in tx().

import type { Tx } from "../db/client.js";
import type { Instrument, Order } from "../generated/prisma/client.js";
import { conflict, forbidden, notFound, unprocessable } from "../lib/errors.js";
import { toMoney } from "../lib/money.js";
import { currentPriceCents } from "./pricing.js";
import { MAX_ACTIVE_ORDERS, isMarketable, newAveragePriceCents, tradeTotals } from "./rules.js";
import type { OrderSide } from "./types.js";

export interface PlaceOrderInput {
  ticker: string;
  side: OrderSide;
  quantity: number;
  limitPriceCents?: number;
}

export interface Trader {
  id: number;
  sandboxId: string;
}

export type OrderWithInstrument = Order & { instrument: Instrument };

export async function placeOrder(
  db: Tx,
  trader: Trader,
  input: PlaceOrderInput,
  options: { now?: Date; jobId?: string } = {},
): Promise<OrderWithInstrument> {
  const now = options.now ?? new Date();

  const instrument = await db.instrument.findUnique({ where: { ticker: input.ticker.toUpperCase() } });
  if (!instrument) {
    throw unprocessable("UNPROCESSABLE", `Unknown instrument ${input.ticker}`, [
      { field: "ticker", issue: "unknown_instrument", message: `No instrument with ticker ${input.ticker}` },
    ]);
  }

  // Rule 6: at most 10 active orders
  const activeOrders = await db.order.count({ where: { userId: trader.id, status: "new" } });
  if (activeOrders >= MAX_ACTIVE_ORDERS) {
    throw conflict("TOO_MANY_ACTIVE_ORDERS", `You already have ${activeOrders} active orders (limit ${MAX_ACTIVE_ORDERS})`, [
      { issue: "limit_reached", message: "Cancel an active order or wait until one is filled" },
    ]);
  }

  const marketPriceCents = await currentPriceCents(db, trader.sandboxId, instrument);
  const type = input.limitPriceCents === undefined ? "market" : "limit";
  const fillNow = type === "market" || isMarketable(input.side, input.limitPriceCents!, marketPriceCents);
  // A filled order executes at the market price; a resting limit order is valued at its limit
  const priceCents = fillNow ? marketPriceCents : input.limitPriceCents!;
  const totals = tradeTotals(input.side, input.quantity, priceCents);

  const base = {
    userId: trader.id,
    instrumentId: instrument.id,
    side: input.side,
    type,
    quantity: input.quantity,
    limitPriceCents: input.limitPriceCents ?? null,
    priceCents,
    amountCents: totals.amount,
    commissionCents: totals.commission,
    jobId: options.jobId ?? null,
    createdAt: now,
  };

  if (input.side === "buy") {
    const user = await db.user.findUniqueOrThrow({ where: { id: trader.id } });
    const available = user.balanceCents - user.reservedCents;

    // Rule 2: not enough money -> the order is saved as rejected (not an HTTP error)
    if (totals.total > available) {
      return db.order.create({
        data: { ...base, status: "rejected", rejectReason: "INSUFFICIENT_FUNDS" },
        include: { instrument: true },
      });
    }
    if (!fillNow) {
      await db.user.update({ where: { id: trader.id }, data: { reservedCents: { increment: totals.total } } });
      return db.order.create({
        data: { ...base, status: "new", reservedCents: totals.total },
        include: { instrument: true },
      });
    }
  } else {
    // Rule 3: cannot sell more than the available quantity -> 409, nothing is saved
    const position = await db.position.findUnique({
      where: { userId_instrumentId: { userId: trader.id, instrumentId: instrument.id } },
    });
    const available = position ? position.quantity - position.reservedQuantity : 0;
    if (input.quantity > available) {
      throw conflict("INSUFFICIENT_POSITION", `Cannot sell ${input.quantity} ${instrument.ticker}: ${available} available`, [
        { field: "quantity", issue: "exceeds_position", message: `Available to sell: ${available}` },
      ]);
    }
    if (!fillNow) {
      await db.position.update({
        where: { id: position!.id },
        data: { reservedQuantity: { increment: input.quantity } },
      });
      return db.order.create({ data: { ...base, status: "new" }, include: { instrument: true } });
    }
  }

  const order = await db.order.create({ data: { ...base, status: "new" }, include: { instrument: true } });
  return fill(db, order, marketPriceCents, { now });
}

// Executes an order: moves money and shares, writes the history.
// Used for immediate fills and for resting limit orders after a price change.
export async function fill(
  db: Tx,
  order: OrderWithInstrument,
  priceCents: number,
  { now = new Date(), fromReservation = false }: { now?: Date; fromReservation?: boolean } = {},
) {
  const totals = tradeTotals(order.side as OrderSide, order.quantity, priceCents);
  const user = await db.user.findUniqueOrThrow({ where: { id: order.userId } });
  const ticker = order.instrument.ticker;
  const position = await db.position.findUnique({
    where: { userId_instrumentId: { userId: order.userId, instrumentId: order.instrumentId } },
  });

  let balance = user.balanceCents;
  let reserved = user.reservedCents;

  if (order.side === "buy") {
    reserved -= order.reservedCents; // a resting buy releases its reservation first
    balance -= totals.amount;
    await db.transaction.create({
      data: {
        userId: user.id,
        type: "buy",
        amountCents: -totals.amount,
        balanceAfterCents: balance,
        description: `Buy ${order.quantity} ${ticker} @ ${toMoney(priceCents).toFixed(2)} (order #${order.id})`,
        orderId: order.id,
        createdAt: now,
      },
    });
    if (position) {
      await db.position.update({
        where: { id: position.id },
        data: {
          quantity: position.quantity + order.quantity,
          avgPriceCents: newAveragePriceCents(position.quantity, position.avgPriceCents, order.quantity, priceCents),
        },
      });
    } else {
      await db.position.create({
        data: { userId: user.id, instrumentId: order.instrumentId, quantity: order.quantity, avgPriceCents: priceCents, createdAt: now },
      });
    }
  } else {
    if (!position) throw new Error(`Invariant: sell order ${order.id} without a position`);
    const quantity = position.quantity - order.quantity;
    // A resting sell order had its shares reserved: release them as they leave the position
    const reservedQuantity = position.reservedQuantity - (fromReservation ? order.quantity : 0);
    if (quantity < 0 || reservedQuantity < 0 || reservedQuantity > quantity) {
      throw new Error(`Invariant broken for position ${position.id}: quantity=${quantity} reserved=${reservedQuantity}`);
    }
    if (quantity === 0) {
      await db.position.delete({ where: { id: position.id } });
    } else {
      await db.position.update({ where: { id: position.id }, data: { quantity, reservedQuantity } });
    }
    balance += totals.amount;
    await db.transaction.create({
      data: {
        userId: user.id,
        type: "sell",
        amountCents: totals.amount,
        balanceAfterCents: balance,
        description: `Sell ${order.quantity} ${ticker} @ ${toMoney(priceCents).toFixed(2)} (order #${order.id})`,
        orderId: order.id,
        createdAt: now,
      },
    });
  }

  balance -= totals.commission;
  await db.transaction.create({
    data: {
      userId: user.id,
      type: "commission",
      amountCents: -totals.commission,
      balanceAfterCents: balance,
      description: `Commission for order #${order.id}`,
      orderId: order.id,
      createdAt: now,
    },
  });

  if (balance < 0 || reserved < 0 || reserved > balance) {
    throw new Error(`Invariant broken for user ${user.id}: balance=${balance} reserved=${reserved}`);
  }
  await db.user.update({ where: { id: user.id }, data: { balanceCents: balance, reservedCents: reserved } });

  return db.order.update({
    where: { id: order.id },
    data: {
      status: "filled",
      priceCents,
      amountCents: totals.amount,
      commissionCents: totals.commission,
      reservedCents: 0,
      executedAt: now,
    },
    include: { instrument: true },
  });
}

// Loads an order of the current user: 404 if it does not exist, 403 if it is someone else's
export async function getOwnedOrder(db: Tx, userId: number, orderId: number): Promise<OrderWithInstrument> {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { instrument: true } });
  if (!order) throw notFound("ORDER_NOT_FOUND", `Order ${orderId} not found`);
  if (order.userId !== userId) throw forbidden("NOT_OWNER", `Order ${orderId} belongs to another user`);
  return order;
}

// Rule 5: only a "new" order can be cancelled; its reservation is released
export async function cancelOrder(db: Tx, userId: number, orderId: number): Promise<OrderWithInstrument> {
  const order = await getOwnedOrder(db, userId, orderId);
  if (order.status !== "new") {
    throw conflict("ORDER_NOT_CANCELLABLE", `Order ${orderId} is ${order.status} and cannot be cancelled`, [
      { field: "status", issue: "invalid_state", message: `Current status: ${order.status}; only "new" can be cancelled` },
    ]);
  }
  if (order.side === "buy") {
    await db.user.update({ where: { id: userId }, data: { reservedCents: { decrement: order.reservedCents } } });
  } else {
    await db.position.update({
      where: { userId_instrumentId: { userId, instrumentId: order.instrumentId } },
      data: { reservedQuantity: { decrement: order.quantity } },
    });
  }
  return db.order.update({
    where: { id: order.id },
    data: { status: "cancelled", cancelledAt: new Date(), reservedCents: 0 },
    include: { instrument: true },
  });
}

// After a price change: fill every resting limit order in the sandbox that became marketable
export async function matchLimitOrders(db: Tx, sandboxId: string, instrumentId: number, priceCents: number) {
  const resting = await db.order.findMany({
    where: { instrumentId, status: "new", user: { sandboxId } },
    include: { instrument: true },
    orderBy: { id: "asc" },
  });
  const filled: number[] = [];
  for (const order of resting) {
    if (order.limitPriceCents !== null && isMarketable(order.side as OrderSide, order.limitPriceCents, priceCents)) {
      await fill(db, order, priceCents, { fromReservation: true });
      filled.push(order.id);
    }
  }
  return filled;
}

export function orderView(order: OrderWithInstrument) {
  const totals = order.side === "buy" ? order.amountCents + order.commissionCents : order.amountCents - order.commissionCents;
  return {
    id: order.id,
    ticker: order.instrument.ticker,
    side: order.side as OrderSide,
    type: order.type as "market" | "limit",
    quantity: order.quantity,
    limitPrice: order.limitPriceCents === null ? null : toMoney(order.limitPriceCents),
    price: toMoney(order.priceCents),
    amount: toMoney(order.amountCents),
    commission: toMoney(order.commissionCents),
    total: toMoney(totals),
    status: order.status as "new" | "filled" | "cancelled" | "rejected",
    rejectReason: order.rejectReason as "INSUFFICIENT_FUNDS" | null,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    executedAt: order.executedAt?.toISOString() ?? null,
    cancelledAt: order.cancelledAt?.toISOString() ?? null,
  };
}
