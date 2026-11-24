// Money helpers. Inside the app money is integer cents; in JSON it is a number
// with up to 2 decimals. Rounding is "half up" (0.005 -> 0.01) everywhere.

export const toMoney = (cents: number): number => cents / 100;

// 152.4 -> 15240. Rejects more than 2 decimals instead of silently rounding.
export function toCents(amount: number): number {
  const cents = Math.round(amount * 100);
  if (Math.abs(cents - amount * 100) > 1e-6) {
    throw new RangeError(`Amount ${amount} has more than 2 decimal places`);
  }
  return cents;
}

export const hasAtMostTwoDecimals = (amount: number): boolean =>
  Math.abs(Math.round(amount * 100) - amount * 100) < 1e-6;

// Integer division with "half up" rounding for non-negative numbers
export const divRound = (numerator: number, denominator: number): number =>
  Math.floor((numerator * 2 + denominator) / (denominator * 2));
