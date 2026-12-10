// Assembles the Express application: middleware order matters, read top to bottom.

import express, { Router } from "express";
import swaggerUi from "swagger-ui-express";
import { config } from "./config.js";
import { ApiError } from "./lib/errors.js";
import { ErrorSchema } from "./lib/schemas.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { ipLimiter, userLimiter } from "./middleware/rateLimit.js";
import { requestContext } from "./middleware/requestContext.js";
import { AuthResponseSchema } from "./modules/auth/schemas.js";
import { authRoutes } from "./modules/auth/routes.js";
import { InstrumentPageSchema, InstrumentSchema, PriceHistorySchema, instrumentRoutes } from "./modules/instruments/routes.js";
import { meRoutes } from "./modules/me/routes.js";
import { SettingsSchema, UserProfileSchema } from "./modules/me/schemas.js";
import { metaRoutes } from "./modules/meta/routes.js";
import { orderRoutes } from "./modules/orders/routes.js";
import { OrderPageSchema, OrderSchema } from "./modules/orders/schemas.js";
import { testingRoutes } from "./modules/testing/routes.js";
import { PortfolioSchema, portfolioRoutes } from "./modules/portfolio/routes.js";
import { TransactionPageSchema, TransactionSchema, transactionRoutes } from "./modules/transactions/routes.js";
import { DocumentPageSchema, DocumentSchema, documentRoutes } from "./modules/documents/routes.js";
import { AdminUserPageSchema, AdminUserSchema, adminRoutes } from "./modules/admin/routes.js";
import { JobSchema, jobRoutes } from "./modules/jobs/routes.js";
import { practiceRoutes } from "./modules/practice/routes.js";
import { publishSchema } from "./openapi/document.js";
import { webUi } from "./web.js";

export const API_VERSIONS = ["v1"] as const;

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);

  // 0. Web UI: static files and client-side routes. Before the rate limiters and the
  //    access log: page assets do not count against API limits and do not flood the log.
  app.use(webUi());

  // 1. Request id + access log
  app.use(requestContext);
  // 2. JSON body parser: malformed JSON -> 400, too large -> 413 (see errorHandler)
  app.use(express.json({ limit: "100kb" }));
  // 3. Global rate limits (per IP, per account)
  app.use(ipLimiter, userLimiter);

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", time: new Date().toISOString() });
  });

  // 4. Versioned API
  const v1Prefix = "/api/v1";
  const v1 = Router();
  v1.use(authRoutes(v1Prefix));
  v1.use(meRoutes(v1Prefix));
  v1.use(instrumentRoutes(v1Prefix));
  v1.use(orderRoutes(v1Prefix));
  v1.use(portfolioRoutes(v1Prefix));
  v1.use(transactionRoutes(v1Prefix));
  v1.use(documentRoutes(v1Prefix));
  v1.use(adminRoutes(v1Prefix));
  v1.use(jobRoutes(v1Prefix));
  v1.use(practiceRoutes(v1Prefix));
  v1.use(metaRoutes(v1Prefix));
  app.use(v1Prefix, v1);

  // 5. Test support (reset / seed), outside of versioning
  app.use("/api/test", testingRoutes("/api/test"));

  // 6. Swagger UI
  app.use(
    "/api/docs",
    swaggerUi.serve,
    swaggerUi.setup(undefined, {
      customSiteTitle: "Broker Sandbox API — training app",
      swaggerOptions: { url: `${v1Prefix}/openapi.json`, persistAuthorization: true, displayRequestDuration: true },
    }),
  );

  // Unknown version: /api/v2/..., /api/v9/...
  app.use("/api", (req, _res, next) => {
    const version = /^\/(v\d+)(\/|$)/.exec(req.path)?.[1];
    if (version && !(API_VERSIONS as readonly string[]).includes(version)) {
      throw new ApiError(404, "UNSUPPORTED_API_VERSION", `API version ${version} does not exist`, [
        { issue: "unsupported_version", message: `Supported versions: ${API_VERSIONS.join(", ")}` },
      ]);
    }
    next();
  });

  // 7. Nothing matched -> 404; anything thrown -> unified error JSON
  app.use(notFoundHandler);
  app.use(errorHandler);

  // JSON Schemas published at /api/v1/schemas/{name}
  for (const [name, schema] of Object.entries({
    Error: ErrorSchema,
    AuthResponse: AuthResponseSchema,
    UserProfile: UserProfileSchema,
    Settings: SettingsSchema,
    Instrument: InstrumentSchema,
    InstrumentPage: InstrumentPageSchema,
    PriceHistory: PriceHistorySchema,
    Order: OrderSchema,
    OrderPage: OrderPageSchema,
    Portfolio: PortfolioSchema,
    Transaction: TransactionSchema,
    TransactionPage: TransactionPageSchema,
    Document: DocumentSchema,
    DocumentPage: DocumentPageSchema,
    AdminUser: AdminUserSchema,
    AdminUserPage: AdminUserPageSchema,
    Job: JobSchema,
  })) {
    publishSchema(name, schema);
  }

  return app;
}
