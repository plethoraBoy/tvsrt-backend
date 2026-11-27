import { defineConfig } from "vitest/config";

/**
 * E2-only isolated test database. The shared `test.db` is used by other
 * agents' suites, so this config pins a dedicated seeded SQLite file to keep
 * POS business-logic evidence deterministic.
 */
export default defineConfig({
  test: {
    env: {
      DATABASE_URL: "file:./e2-pos-test.db",
    },
    testTimeout: 20000,
    hookTimeout: 20000,
    fileParallelism: false,
  },
});
