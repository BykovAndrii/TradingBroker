// One error format for the whole API:
//   { "code": "ORDER_NOT_FOUND", "message": "Order 42 not found", "details": [] }
//
// Handlers never build error responses by hand: they throw an ApiError
// and the error handler (src/middleware/errorHandler.ts) turns it into JSON.

export interface ErrorDetail {
  field?: string; // "quantity", "query.page", "header.Idempotency-Key"
  issue: string; // machine-readable: "required", "too_small", "invalid_type"...
  message: string; // human-readable
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ErrorDetail[];
  readonly headers: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    details: ErrorDetail[] = [],
    headers: Record<string, string> = {},
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }

  toJSON() {
    return { code: this.code, message: this.message, details: this.details };
  }
}

// Catalog of every error code the API can return. Also published in OpenAPI.
export const ERROR_CODES = {
  // 400
  MALFORMED_JSON: "Request body is not valid JSON",
  VALIDATION_ERROR: "Request does not match the schema (missing fields, wrong types, bad query or path parameters)",
  // 401
  TOKEN_MISSING: "No Authorization: Bearer <token> header",
  TOKEN_INVALID: "Token is malformed, has a wrong signature or was not issued by this API",
  TOKEN_EXPIRED: "Access token has expired, use POST /auth/refresh",
  SESSION_REVOKED: "Session was closed by logout, password change or reset",
  INVALID_CREDENTIALS: "Wrong email or password",
  REFRESH_TOKEN_INVALID: "Refresh token is unknown, expired or already used",
  // 403
  FORBIDDEN: "Role does not allow this action",
  USER_BLOCKED: "User is blocked by an administrator",
  NOT_OWNER: "Resource belongs to another user",
  FULL_RESET_DISABLED: "Full database reset is available only when APP_MODE=local",
  // 404
  NOT_FOUND: "Route does not exist",
  UNSUPPORTED_API_VERSION: "API version does not exist",
  INSTRUMENT_NOT_FOUND: "No instrument with this ticker",
  ORDER_NOT_FOUND: "No order with this id",
  DOCUMENT_NOT_FOUND: "No document with this id",
  JOB_NOT_FOUND: "No job with this id",
  USER_NOT_FOUND: "No user with this id",
  // 405, 406
  METHOD_NOT_ALLOWED: "HTTP method is not supported on this route (see Allow header)",
  NOT_ACCEPTABLE: "Accept header does not allow any media type this route can return",
  // 409
  EMAIL_TAKEN: "User with this email already exists",
  TOO_MANY_ACTIVE_ORDERS: "Limit of active (new) orders reached",
  INSUFFICIENT_POSITION: "Not enough shares available to sell",
  ORDER_NOT_CANCELLABLE: "Only orders in status new can be cancelled",
  CANNOT_BLOCK_ADMIN: "Administrators cannot be blocked",
  DOCUMENT_LIMIT_REACHED: "Maximum number of documents reached",
  // 413, 415
  PAYLOAD_TOO_LARGE: "JSON request body is too large",
  FILE_TOO_LARGE: "Uploaded file exceeds the size limit",
  UNSUPPORTED_MEDIA_TYPE: "Content-Type of the request or the uploaded file is not supported",
  // 422
  UNPROCESSABLE: "Request is well-formed but values break the rules (ranges, formats, references)",
  IDEMPOTENCY_KEY_REUSED: "Idempotency-Key was already used with a different request body",
  // 429
  RATE_LIMITED: "Too many requests, see Retry-After",
  // 500, 503
  INTERNAL_ERROR: "Unexpected server error",
  SERVICE_UNAVAILABLE: "Service is temporarily unavailable",
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

// Small factories keep handlers short: throw notFound("ORDER_NOT_FOUND", "...")
export const badRequest = (code: ErrorCode, message: string, details: ErrorDetail[] = []) =>
  new ApiError(400, code, message, details);

export const unauthorized = (code: ErrorCode, message: string) =>
  new ApiError(401, code, message, [], {
    // RFC 6750: tells the client which auth scheme is expected
    "WWW-Authenticate": `Bearer error="invalid_token", error_description="${message}"`,
  });

export const forbidden = (code: ErrorCode, message: string) => new ApiError(403, code, message);
export const notFound = (code: ErrorCode, message: string) => new ApiError(404, code, message);
export const conflict = (code: ErrorCode, message: string, details: ErrorDetail[] = []) =>
  new ApiError(409, code, message, details);
export const unprocessable = (code: ErrorCode, message: string, details: ErrorDetail[] = []) =>
  new ApiError(422, code, message, details);
