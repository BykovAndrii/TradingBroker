// Turns anything thrown in a handler into the unified error JSON.

import type { ErrorRequestHandler, RequestHandler } from "express";
import { ApiError } from "../lib/errors.js";

export const notFoundHandler: RequestHandler = (req) => {
  throw new ApiError(404, "NOT_FOUND", `Route ${req.method} ${req.path} does not exist`);
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const apiError = toApiError(err);

  // Planned errors (ApiError) are part of the contract; log only real surprises
  if (!(err instanceof ApiError) && apiError.status >= 500) {
    console.error(`[${req.id}] ${req.method} ${req.originalUrl}`, err);
  }

  res.set(apiError.headers);
  res.status(apiError.status).json(apiError.toJSON());
};

function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;

  // Errors from express.json() (body-parser) carry a "type" field
  const type = (err as { type?: string })?.type;
  if (type === "entity.parse.failed") {
    return new ApiError(400, "MALFORMED_JSON", "Request body is not valid JSON", [
      { issue: "malformed_json", message: (err as Error).message },
    ]);
  }
  if (type === "entity.too.large") {
    return new ApiError(413, "PAYLOAD_TOO_LARGE", "Request body is too large");
  }
  if (type === "encoding.unsupported" || type === "charset.unsupported") {
    return new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Unsupported request body encoding");
  }

  // Never leak internals (stack traces, SQL) to the client
  return new ApiError(500, "INTERNAL_ERROR", "Unexpected server error");
}
