// Idempotency-Key for POST /orders (follows the IETF draft "The Idempotency-Key HTTP Header Field").
//
//   first request with a key            -> order is created, response is stored for 24 h
//   same key + same body                -> stored response is returned again, no new order,
//                                          header Idempotent-Replayed: true
//   same key + different body           -> 422 IDEMPOTENCY_KEY_REUSED
//   request failed (4xx)                -> nothing is stored, the client may retry with the key
//
// Everything runs in one database transaction, and transactions run one at a time,
// so two parallel requests with the same key cannot create two orders: the second
// one waits and gets the stored response.

import type { Request } from "express";
import { z } from "zod";
import type { Tx } from "../../db/client.js";
import { sha256 } from "../../lib/crypto.js";
import { unprocessable } from "../../lib/errors.js";
import { validate } from "../../lib/validation.js";

const TTL_MS = 24 * 60 * 60 * 1000;

export const IdempotencyHeaders = z.object({
  "Idempotency-Key": z
    .string()
    .min(1)
    .max(100)
    .regex(/^[\x21-\x7e]+$/, "Only printable ASCII without spaces")
    .optional()
    .meta({ description: "Any unique string, e.g. a UUID. Repeating the request with the same key does not create a second order." }),
});

export function idempotencyKey(req: Request): string | undefined {
  return validate(IdempotencyHeaders, { "Idempotency-Key": req.get("Idempotency-Key") }, "header")["Idempotency-Key"];
}

export interface StoredResponse {
  status: number;
  body: unknown;
  replayed: boolean;
}

export async function withIdempotency(
  db: Tx,
  userId: number,
  key: string,
  requestBody: unknown,
  produce: () => Promise<{ status: number; body: unknown }>,
): Promise<StoredResponse> {
  const requestHash = sha256(JSON.stringify(requestBody));
  const existing = await db.idempotencyKey.findUnique({ where: { userId_key: { userId, key } } });

  if (existing && existing.expiresAt > new Date()) {
    if (existing.requestHash !== requestHash) {
      throw unprocessable("IDEMPOTENCY_KEY_REUSED", "This Idempotency-Key was already used with a different request body", [
        { field: "header.Idempotency-Key", issue: "reused", message: "Use a new key for a different request" },
      ]);
    }
    return { status: existing.responseStatus, body: JSON.parse(existing.responseBody), replayed: true };
  }
  if (existing) await db.idempotencyKey.delete({ where: { id: existing.id } }); // expired

  const result = await produce();
  await db.idempotencyKey.create({
    data: {
      userId,
      key,
      requestHash,
      responseStatus: result.status,
      responseBody: JSON.stringify(result.body),
      expiresAt: new Date(Date.now() + TTL_MS),
    },
  });
  return { ...result, replayed: false };
}
