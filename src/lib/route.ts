// defineRoute() registers one endpoint twice: in Express (so it works)
// and in the OpenAPI registry (so it shows up in Swagger with the same schemas).
// It also applies the checks every endpoint needs:
//   - authentication / role            -> 401 / 403
//   - Accept header                    -> 406 NOT_ACCEPTABLE
//   - Content-Type of a JSON body      -> 415 UNSUPPORTED_MEDIA_TYPE
//   - wrong HTTP method on known path  -> 405 METHOD_NOT_ALLOWED + Allow header

import type { NextFunction, Request, RequestHandler, Response, Router } from "express";
import type { ZodObject, ZodType } from "zod";
import { registry, bearerAuth } from "../openapi/registry.js";
import { ApiError, ERROR_CODES, type ErrorCode } from "./errors.js";
import { ErrorSchema } from "./schemas.js";
import { authenticate, requireRole } from "../middleware/auth.js";

type Method = "get" | "post" | "put" | "patch" | "delete";

interface ResponseSpec {
  description: string;
  schema?: ZodType;
  contentType?: string; // default application/json
  headers?: Record<string, { description: string; schema?: { type: "string" | "integer" } }>;
}

export interface RouteSpec {
  method: Method;
  path: string; // OpenAPI style, relative to the router: "/orders/{id}"
  tags: string[];
  summary: string;
  description?: string;
  auth?: "public" | "user" | "admin"; // default "user"
  body?: ZodType;
  multipart?: ZodType; // documented only; parsing is done by multer in the route
  query?: ZodObject;
  params?: ZodObject;
  headers?: ZodObject;
  produces?: string[]; // media types the route can return, default ["application/json"]
  errors?: Partial<Record<number, ErrorCode[]>>; // route-specific errors for the docs
  responses: Record<number, ResponseSpec>;
  middleware?: RequestHandler[];
  handler: (req: Request, res: Response, next: NextFunction) => unknown;
}

const errorResponse = (codes: ErrorCode[]) => ({
  description: codes.map((code) => `\`${code}\` — ${ERROR_CODES[code]}`).join("<br>"),
  content: { "application/json": { schema: ErrorSchema } },
});

export class RouteGroup {
  private readonly methodsByPath = new Map<string, Set<string>>();

  constructor(
    readonly router: Router,
    private readonly docsPrefix: string, // "/api/v1"
  ) {}

  add(spec: RouteSpec): this {
    const auth = spec.auth ?? "user";
    const expressPath = spec.path.replace(/\{(\w+)\}/g, ":$1");
    const produces = spec.produces ?? ["application/json"];

    const chain: RequestHandler[] = [acceptCheck(produces)];
    if (auth !== "public") chain.push(authenticate);
    if (auth === "admin") chain.push(requireRole("admin"));
    if (spec.body) chain.push(jsonContentTypeCheck);
    chain.push(...(spec.middleware ?? []), spec.handler as RequestHandler);

    this.router[spec.method](expressPath, ...chain);

    const methods = this.methodsByPath.get(expressPath) ?? new Set<string>();
    methods.add(spec.method.toUpperCase());
    this.methodsByPath.set(expressPath, methods);

    this.document(spec, auth);
    return this;
  }

  // Call after all routes: any other method on a known path -> 405 with Allow header
  finalize(): Router {
    for (const [path, methods] of this.methodsByPath) {
      const allow = [...methods, ...(methods.has("GET") ? ["HEAD"] : []), "OPTIONS"].join(", ");
      this.router.all(path, (req, res) => {
        res.set("Allow", allow);
        if (req.method === "OPTIONS") return res.status(204).end();
        throw new ApiError(405, "METHOD_NOT_ALLOWED", `Method ${req.method} is not allowed on this route`, [], {
          Allow: allow,
        });
      });
    }
    return this.router;
  }

  private document(spec: RouteSpec, auth: "public" | "user" | "admin") {
    const responses: Record<string, unknown> = {};
    for (const [status, response] of Object.entries(spec.responses)) {
      responses[status] = {
        description: response.description,
        ...(response.headers ? { headers: response.headers } : {}),
        ...(response.schema
          ? { content: { [response.contentType ?? "application/json"]: { schema: response.schema } } }
          : response.contentType
            ? { content: { [response.contentType]: { schema: { type: "string" } } } }
            : {}),
      };
    }

    // Errors that every route of this kind can return
    const errors: Partial<Record<number, ErrorCode[]>> = { ...spec.errors };
    const addError = (status: number, ...codes: ErrorCode[]) => {
      errors[status] = [...new Set([...(errors[status] ?? []), ...codes])];
    };
    if (spec.body) {
      addError(400, "MALFORMED_JSON", "VALIDATION_ERROR");
      addError(415, "UNSUPPORTED_MEDIA_TYPE");
    }
    if (spec.query || spec.params) addError(400, "VALIDATION_ERROR");
    if (auth !== "public") {
      addError(401, "TOKEN_MISSING", "TOKEN_INVALID", "TOKEN_EXPIRED", "SESSION_REVOKED");
      addError(403, "USER_BLOCKED");
    }
    if (auth === "admin") addError(403, "FORBIDDEN");
    addError(406, "NOT_ACCEPTABLE");
    addError(429, "RATE_LIMITED");
    for (const [status, codes] of Object.entries(errors)) {
      if (codes?.length) responses[status] = errorResponse(codes);
    }

    const body = spec.body
      ? { required: true, content: { "application/json": { schema: spec.body } } }
      : spec.multipart
        ? { required: true, content: { "multipart/form-data": { schema: spec.multipart } } }
        : undefined;

    registry.registerPath({
      method: spec.method,
      path: this.docsPrefix + spec.path,
      tags: spec.tags,
      summary: spec.summary,
      ...(spec.description ? { description: spec.description } : {}),
      ...(auth !== "public" ? { security: [{ [bearerAuth.name]: [] }] } : {}),
      request: {
        ...(spec.params ? { params: spec.params } : {}),
        ...(spec.query ? { query: spec.query } : {}),
        ...(spec.headers ? { headers: spec.headers } : {}),
        ...(body ? { body } : {}),
      },
      responses: responses as never,
    });
  }
}

// 406: the client asked (Accept) for a format this route cannot produce
function acceptCheck(produces: string[]): RequestHandler {
  return (req, _res, next) => {
    if (req.get("accept") && !req.accepts(produces)) {
      throw new ApiError(406, "NOT_ACCEPTABLE", `This route returns ${produces.join(", ")}`, [
        { field: "header.Accept", issue: "not_acceptable", message: `Supported: ${produces.join(", ")}` },
      ]);
    }
    next();
  };
}

// 415: there is a body, but it is not JSON (express.json() ignored it)
const jsonContentTypeCheck: RequestHandler = (req, _res, next) => {
  const hasBody = req.get("transfer-encoding") !== undefined || Number(req.get("content-length") ?? 0) > 0;
  if (hasBody && !req.is("application/json")) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Request body must be application/json", [
      { field: "header.Content-Type", issue: "unsupported", message: `Got ${req.get("content-type") ?? "none"}` },
    ]);
  }
  next();
};
