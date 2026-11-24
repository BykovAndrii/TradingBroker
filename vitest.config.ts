import { defineConfig } from "vitest/config";

// End-to-end tests: they call a running server (BASE_URL), like an external client would.
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
