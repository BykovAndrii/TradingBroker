// Random Idempotency-Key for POST /orders. crypto.randomUUID() exists only on https and localhost;
// getRandomValues also works when the app is opened over plain http by IP address.

export function randomKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
