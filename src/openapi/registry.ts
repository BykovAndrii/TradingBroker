// Shared OpenAPI registry. Every route registers itself here (see src/lib/route.ts),
// so the documentation is generated from the same zod schemas that validate requests.

import { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";

export const registry = new OpenAPIRegistry();

export const bearerAuth = registry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
  bearerFormat: "JWT",
  description: "Access token from POST /auth/login or /auth/register",
});
