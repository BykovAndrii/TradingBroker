// Formatting for the screen. Money always has 2 decimals and a thousands separator: 10,000.00

const moneyFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const money = (value: number) => moneyFormat.format(value);

// +2.30 / −1.15: explicit sign for changes and profit
export const signedMoney = (value: number) => (value > 0 ? "+" : value < 0 ? "−" : "") + money(Math.abs(value));

export const signedPercent = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}%`;

export const trend = (value: number) => (value > 0 ? "up" : value < 0 ? "down" : "flat");

// Dates come from the API in UTC; the UI shows them in UTC too, so a test sees the same text everywhere
const dateTimeFormat = new Intl.DateTimeFormat("en-GB", {
  year: "numeric",
  month: "short",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});
const dateFormat = new Intl.DateTimeFormat("en-GB", { year: "numeric", month: "short", day: "2-digit", timeZone: "UTC" });

export const dateTime = (iso: string) => `${dateTimeFormat.format(new Date(iso))} UTC`;
export const date = (iso: string) => dateFormat.format(new Date(iso));

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
