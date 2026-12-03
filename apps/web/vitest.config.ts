import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/**
 * The web app's unit tests.
 *
 * Only PURE modules are tested here: the admin console's value sets and query
 * builders. They carry no React rendering, no Next.js runtime and no network
 * access, so the suite stays fast and never needs a backend.
 *
 * The components themselves are covered by the static audits instead:
 *  - `scripts/audit-admin-web-paths.cjs`  → request paths + HTTP methods
 *  - `scripts/audit-admin-tokens.cjs`      → hardcoded colours
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"]
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url))
    }
  }
});
