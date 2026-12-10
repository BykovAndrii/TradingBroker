// Serves the web UI (stage 2) built by `npm run build:web` into web/dist.
// Every GET outside /api gets index.html: the React router in the browser picks the page.
// Without a build (API-only development) the root URL keeps redirecting to Swagger UI.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import express, { Router } from "express";

// src/web.ts (tsx) and dist/web.js (build) are both one level below the project root
export const WEB_DIST = fileURLToPath(new URL("../web/dist", import.meta.url));

const isApiPath = (path: string) => path === "/api" || path.startsWith("/api/");

export function webUi(): Router {
  const router = Router();
  const indexHtml = `${WEB_DIST}/index.html`;

  if (!existsSync(indexHtml)) {
    router.get("/", (_req, res) => res.redirect("/api/docs"));
    return router;
  }

  // Vite puts a content hash into asset names (index-3f2a1b.js): safe to cache for a year
  router.use("/assets", express.static(`${WEB_DIST}/assets`, { immutable: true, maxAge: "1y" }));
  router.use(express.static(WEB_DIST, { index: false }));

  // Client-side routes: /market, /orders?status=new ... A missing /assets file stays a 404.
  router.use((req, res, next) => {
    if ((req.method !== "GET" && req.method !== "HEAD") || isApiPath(req.path) || req.path.startsWith("/assets/")) {
      return next();
    }
    res.set("Cache-Control", "no-cache").sendFile(indexHtml);
  });

  return router;
}
