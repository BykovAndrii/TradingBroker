import { Router } from "express";
import { z } from "zod";
import { RULES_TEXT } from "../../domain/rules.js";
import { notFound } from "../../lib/errors.js";
import { RouteGroup } from "../../lib/route.js";
import { parseParams } from "../../lib/validation.js";
import { jsonSchema, openApiDocument, publishedSchemaNames } from "../../openapi/document.js";

const RulesSchema = z
  .strictObject({
    rules: z.array(z.strictObject({ id: z.number().int(), title: z.string(), text: z.string() })),
  })
  .meta({ id: "Rules" });

const SchemaNameParams = z.object({ name: z.string().regex(/^[A-Za-z]+$/).meta({ example: "Order" }) });

const baseUrl = (req: { protocol: string; get(name: string): string | undefined }) => `${req.protocol}://${req.get("host")}`;

export function metaRoutes(prefix: string) {
  const routes = new RouteGroup(Router(), prefix);

  routes.add({
    method: "get",
    path: "/rules",
    tags: ["Meta"],
    summary: "Business rules in plain English",
    auth: "public",
    responses: { 200: { description: "Rules", schema: RulesSchema } },
    handler: (_req, res) => {
      res.json({ rules: RULES_TEXT });
    },
  });

  routes.add({
    method: "get",
    path: "/openapi.json",
    tags: ["Meta"],
    summary: "This OpenAPI document",
    auth: "public",
    responses: { 200: { description: "OpenAPI 3.0 document" } },
    handler: (_req, res) => {
      res.json(openApiDocument());
    },
  });

  routes.add({
    method: "get",
    path: "/schemas",
    tags: ["Meta"],
    summary: "List of published JSON Schemas (draft-07) for contract checks",
    auth: "public",
    responses: {
      200: {
        description: "Schema names and URLs",
        schema: z.strictObject({ schemas: z.array(z.strictObject({ name: z.string(), url: z.string() })) }),
      },
    },
    handler: (req, res) => {
      res.json({
        schemas: publishedSchemaNames().map((name) => ({ name, url: `${baseUrl(req)}${prefix}/schemas/${name}` })),
      });
    },
  });

  routes.add({
    method: "get",
    path: "/schemas/{name}",
    tags: ["Meta"],
    summary: "One JSON Schema, e.g. /schemas/Order",
    auth: "public",
    params: SchemaNameParams,
    produces: ["application/json", "application/schema+json"],
    responses: { 200: { description: "JSON Schema draft-07 (application/json, or application/schema+json if you ask for it)" } },
    errors: { 404: ["NOT_FOUND"] },
    handler: (req, res) => {
      const { name } = parseParams(SchemaNameParams, req);
      const schema = jsonSchema(name, baseUrl(req));
      if (!schema) throw notFound("NOT_FOUND", `No schema named ${name}. See ${prefix}/schemas`);
      const type = req.accepts(["application/json", "application/schema+json"]) || "application/json";
      res.type(type).send(JSON.stringify(schema, null, 2));
    },
  });

  return routes.finalize();
}
