// Business rules the UI needs for live calculations in the order dialog.
// The same formulas as src/domain/rules.ts on the server: money in cents, rounding half up.
// The server stays the judge: these numbers are only a preview.

export const MIN_COMMISSION_CENTS = 100; // 1.00
export const COMMISSION_PERMILLE = 5; // 0.5%

const divRound = (numerator: number, denominator: number) => Math.floor((numerator * 2 + denominator) / (denominator * 2));

export const toCents = (amount: number) => Math.round(amount * 100);
export const fromCents = (cents: number) => cents / 100;

export function commissionCents(amountCents: number): number {
  return Math.max(MIN_COMMISSION_CENTS, divRound(amountCents * COMMISSION_PERMILLE, 1000));
}

export function orderPreview(side: "buy" | "sell", quantity: number, price: number) {
  const amount = quantity * toCents(price);
  const commission = commissionCents(amount);
  const total = side === "buy" ? amount + commission : amount - commission;
  return { amount: fromCents(amount), commission: fromCents(commission), total: fromCents(total) };
}

// Rule 7: a whole number greater than zero
export const isValidQuantity = (text: string) => /^\d+$/.test(text.trim()) && Number(text) > 0 && Number(text) <= 1_000_000;

// A price with at most 2 decimals, greater than zero
export const isValidPrice = (text: string) => /^\d+(\.\d{1,2})?$/.test(text.trim()) && Number(text) > 0 && Number(text) <= 1_000_000;
