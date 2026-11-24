// Request validation with zod.
//
// 400 vs 422 — the rule used across the whole API:
//   400 VALIDATION_ERROR  the request does not fit the schema: a required field
//                         is missing, a field has the wrong JSON type, an enum
//                         value is unknown, a query/path parameter is malformed.
//   422 UNPROCESSABLE     the shape is right, but a value breaks a rule: quantity
//                         is 0 or 1.5, email has a bad format, password is weak,
//                         a referenced ticker does not exist.
// One zod schema describes both levels; the zod issue code tells which level failed.

import type { Request } from "express";
import { z } from "zod";
import { ApiError, type ErrorDetail } from "./errors.js";

type Location = "body" | "query" | "params" | "header";

const SHAPE_ISSUES = new Set(["invalid_type", "invalid_value", "unrecognized_keys", "invalid_union", "invalid_key"]);

function isShapeIssue(issue: z.core.$ZodIssue): boolean {
  // z.number().int() reports 1.5 as invalid_type/expected "int": that's a value rule (422)
  if (issue.code === "invalid_type" && issue.expected === "int") return typeof issue.input !== "number";
  return SHAPE_ISSUES.has(issue.code);
}

function toDetail(issue: z.core.$ZodIssue, location: Location): ErrorDetail {
  const path = issue.path.join(".");
  const field = location === "body" ? path || undefined : [location, path].filter(Boolean).join(".");
  const missing = (issue.code === "invalid_type" || issue.code === "invalid_value") && issue.input === undefined;
  let issueName: string = issue.code;
  if (missing) issueName = "required";
  else if (issue.code === "invalid_type" && issue.expected === "int") issueName = "not_integer";
  return {
    ...(field ? { field } : {}),
    issue: issueName,
    message: missing ? "Field is required" : issue.message,
  };
}

export function validate<S extends z.ZodType>(schema: S, value: unknown, location: Location): z.output<S> {
  // reportInput: issues carry the offending value, used to tell "missing" from "wrong type"
  const result = schema.safeParse(value, { reportInput: true });
  if (result.success) return result.data;

  const issues = result.error.issues;
  const details = issues.map((issue) => toDetail(issue, location));
  // Query, path and header problems are always 400: there is no "semantic" level for them
  const shapeProblem = location !== "body" || issues.some(isShapeIssue);
  if (shapeProblem) {
    throw new ApiError(400, "VALIDATION_ERROR", `Invalid request ${location === "params" ? "path parameters" : location}`, details);
  }
  throw new ApiError(422, "UNPROCESSABLE", "Request values break the rules", details);
}

export const parseBody = <S extends z.ZodType>(schema: S, req: Request) => {
  // express.json() leaves req.body undefined when there is no body at all
  return validate(schema, req.body ?? {}, "body");
};
export const parseQuery = <S extends z.ZodType>(schema: S, req: Request) => validate(schema, req.query, "query");
export const parseParams = <S extends z.ZodType>(schema: S, req: Request) => validate(schema, req.params, "params");

// Reusable building blocks for query/path parameters (they always arrive as strings)
export const intParam = (name: string) =>
  z
    .string()
    .regex(/^\d+$/, `${name} must be a positive integer`)
    .transform(Number)
    .pipe(z.number().int().positive().max(2_147_483_647));
