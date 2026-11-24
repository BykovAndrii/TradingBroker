// X-Request-Id: taken from the client (if it sent a sane one) or generated.
// Returned in every response, so a failed test can be matched with a server log line.

import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import { config } from "../config.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      id: string;
    }
  }
}

export const requestContext: RequestHandler = (req, res, next) => {
  const incoming = req.get("x-request-id");
  req.id = incoming && /^[\w.:-]{1,100}$/.test(incoming) ? incoming : randomUUID();
  res.set("X-Request-Id", req.id);

  if (config.logRequests) {
    const started = process.hrtime.bigint();
    res.on("finish", () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms id=${req.id}`);
    });
  }
  next();
};
