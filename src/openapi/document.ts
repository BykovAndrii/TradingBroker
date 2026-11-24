// Builds the OpenAPI document and the standalone JSON Schemas from the registry.

import { OpenApiGeneratorV3 } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { config } from "../config.js";
import { ERROR_CODES } from "../lib/errors.js";
import { registry } from "./registry.js";

const description = `
Training API of a fictional broker, built for practicing API test automation.
**All data is made up.**

### Conventions
- Versioned paths: \`/api/v1/...\`
- Every error: \`{ "code": "...", "message": "...", "details": [...] }\`. Full list of codes below.
- 400 vs 422: **400** — the request does not fit the schema (missing field, wrong type, bad query or path parameter, malformed JSON);
  **422** — the shape is right but a value breaks a rule (quantity 0 or 1.5, unknown ticker, weak password).
- Money: numbers with 2 decimals. Dates: ISO 8601 in UTC.
- Pagination: \`page\` (from 1) and \`size\` (1..100); response \`{ items, page, size, totalItems, totalPages }\`.
- Every response has an \`X-Request-Id\` header (send your own to correlate).
- Rate limits: \`X-RateLimit-Limit\`, \`X-RateLimit-Remaining\`, \`X-RateLimit-Reset\` (Unix seconds); on 429 also \`Retry-After\` (seconds).
- JSON Schemas of the key responses: [/api/v1/schemas](/api/v1/schemas)
- Business rules: [/api/v1/rules](/api/v1/rules)

### Demo accounts
\`client@test.local\` / \`admin@test.local\`, password \`Password1!\`. Or register your own: every user gets an own sandbox.

### Error codes
| Code | Meaning |
|------|---------|
${Object.entries(ERROR_CODES)
  .map(([code, text]) => `| \`${code}\` | ${text} |`)
  .join("\n")}
`;

let cached: object | undefined;

export function openApiDocument() {
  cached ??= new OpenApiGeneratorV3(registry.definitions).generateDocument({
    openapi: "3.0.3",
    info: { title: "Broker Sandbox API", version: "1.0.0", description },
    servers: [{ url: config.publicUrl || "/" }],
    tags: [
      { name: "Auth" },
      { name: "Profile" },
      { name: "Instruments" },
      { name: "Orders" },
      { name: "Portfolio" },
      { name: "Transactions" },
      { name: "Documents" },
      { name: "Jobs" },
      { name: "Admin" },
      { name: "Practice", description: "Endpoints for interview topics: rate limit, flaky responses" },
      { name: "Meta" },
      { name: "Test support", description: "Reset and seed. Not versioned, not part of the product." },
    ],
  });
  return cached;
}

// ---------- Standalone JSON Schemas (draft-07) for contract tests ----------

const schemas = new Map<string, z.ZodType>();

export function publishSchema(name: string, schema: z.ZodType) {
  schemas.set(name, schema);
}

export const publishedSchemaNames = () => [...schemas.keys()].sort();

// zod puts "example" into the schema; draft-07 knows only "examples" (an array).
// Keys inside "properties"/"definitions" are field names, not keywords: leave them as is.
function exampleToExamples(node: unknown, namesMap = false): unknown {
  if (Array.isArray(node)) return node.map((item) => exampleToExamples(item));
  if (node && typeof node === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      if (namesMap) result[key] = exampleToExamples(value);
      else if (key === "example") result.examples = [value];
      // z.number().int() adds the safe-integer range: true but noisy, drop it
      else if ((key === "minimum" || key === "maximum") && Math.abs(value as number) === Number.MAX_SAFE_INTEGER) continue;
      else result[key] = exampleToExamples(value, key === "properties" || key === "definitions");
    }
    return result;
  }
  return node;
}

export function jsonSchema(name: string, baseUrl: string): object | undefined {
  const schema = schemas.get(name);
  if (!schema) return undefined;
  const generated = exampleToExamples(z.toJSONSchema(schema, { target: "draft-07" })) as {
    $ref?: string;
    definitions?: Record<string, object>;
  };
  // zod returns { $ref: "#/definitions/Name", definitions: {...} }: lift the root definition up
  const { $ref, definitions = {}, ...rest } = generated;
  const rootName = $ref?.replace("#/definitions/", "");
  const root = rootName ? definitions[rootName] : rest;
  if (rootName) delete definitions[rootName];
  const rewritten = JSON.parse(JSON.stringify(root).replaceAll(`"#/definitions/${rootName}"`, '"#"'));
  return {
    $schema: "http://json-schema.org/draft-07/schema#",
    $id: `${baseUrl}/api/v1/schemas/${name}`,
    title: name,
    ...rewritten,
    ...(Object.keys(definitions).length ? { definitions } : {}),
  };
}
