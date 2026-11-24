// Business rules of the broker. Pure functions, no database: easy to read and to test.
// The same rules are published at GET /api/v1/rules and will be shown on the "Rules" page.

import { divRound } from "../lib/money.js";

export const COMMISSION_RATE_PERMILLE = 5; // 0.5% = 5 per mille
export const MIN_COMMISSION_CENTS = 100; // 1.00
export const MAX_ACTIVE_ORDERS = 10;

// Rule 1: commission is 0.5% of the trade amount, but at least 1.00
export function commissionCents(amountCents: number): number {
  return Math.max(MIN_COMMISSION_CENTS, divRound(amountCents * COMMISSION_RATE_PERMILLE, 1000));
}

// Rule 4: average price after a purchase, rounded half up to cents
//   (oldQty * oldAvg + newQty * price) / (oldQty + newQty)
export function newAveragePriceCents(oldQty: number, oldAvgCents: number, buyQty: number, priceCents: number): number {
  return divRound(oldQty * oldAvgCents + buyQty * priceCents, oldQty + buyQty);
}

// Total cost of a buy (amount + commission) and net proceeds of a sell (amount - commission)
export function tradeTotals(side: "buy" | "sell", quantity: number, priceCents: number) {
  const amount = quantity * priceCents;
  const commission = commissionCents(amount);
  const total = side === "buy" ? amount + commission : amount - commission;
  return { amount, commission, total };
}

// A limit order executes when the market price is at least as good as the limit
export function isMarketable(side: "buy" | "sell", limitPriceCents: number, marketPriceCents: number): boolean {
  return side === "buy" ? marketPriceCents <= limitPriceCents : marketPriceCents >= limitPriceCents;
}

export const RULES_TEXT = [
  {
    id: 1,
    title: "Commission",
    text: "Every trade costs 0.5% of the trade amount (price × quantity), but not less than 1.00. Rounded half up to 2 decimals.",
  },
  {
    id: 2,
    title: "Enough money to buy",
    text: "A buy order needs available balance ≥ amount + commission. Otherwise the order is created with status \"rejected\" and rejectReason \"INSUFFICIENT_FUNDS\". Available balance = balance − money reserved by active buy limit orders.",
  },
  {
    id: 3,
    title: "Cannot sell more than you have",
    text: "A sell order quantity must not exceed the available quantity of the position (quantity − shares reserved by active sell limit orders). Otherwise the request fails with 409 INSUFFICIENT_POSITION and no order is created.",
  },
  {
    id: 4,
    title: "Average price",
    text: "After each purchase: (old quantity × old average + new quantity × price) / total quantity, rounded half up to 2 decimals. Selling does not change the average price.",
  },
  {
    id: 5,
    title: "Cancellation",
    text: "Only an order in status \"new\" can be cancelled. Cancelling releases the reserved money or shares. Any other status → 409 ORDER_NOT_CANCELLABLE.",
  },
  {
    id: 6,
    title: "Active orders limit",
    text: "A user can have at most 10 orders in status \"new\". The 11th order request fails with 409 TOO_MANY_ACTIVE_ORDERS.",
  },
  {
    id: 7,
    title: "Quantity",
    text: "Quantity is a whole number greater than zero. 0, negative and fractional numbers → 422.",
  },
  {
    id: 8,
    title: "Market and limit orders",
    text: "Without limitPrice the order is a market order and is filled immediately at the current price. With limitPrice it is a limit order: filled immediately if the price is already good enough (buy: price ≤ limit, sell: price ≥ limit), otherwise it stays \"new\" and is filled when an admin changes the price. A filled limit order executes at the current market price.",
  },
] as const;
