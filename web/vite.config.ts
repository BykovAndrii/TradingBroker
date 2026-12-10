// Web UI build. `npm run dev:web` serves it on :5173 and proxies /api to the API on :3000;
// `npm run build:web` writes web/dist, which the API server then serves on :3000.

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": process.env.API_URL ?? "http://localhost:3000" },
  },
  build: { outDir: "dist", emptyOutDir: true },
});
