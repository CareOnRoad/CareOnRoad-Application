/**
 * Vitest config for the OPT-IN live network smoke test.
 *
 * Why a separate config:
 *   The default config (`vitest.config.ts`) excludes the live smoke test so
 *   the normal `pnpm.cmd test` run never spends the operator's Goong quota.
 *   This config re-includes exactly that one file and nothing else.
 *
 * Usage:
 *   pnpm.cmd --filter @careonroad/api exec vitest run --config vitest.live.config.ts
 */
import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/features/places/__tests__/goong-live-smoke.test.ts"],
    // Nothing is excluded here on purpose: this config exists ONLY to run
    // the live test.
    exclude: [],
    testTimeout: 30_000
  },
  resolve: {
    alias: {
      "@": new URL("./src", import.meta.url).pathname
    }
  }
});
