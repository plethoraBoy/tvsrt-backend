import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: {
      DATABASE_URL:
        process.env.TEST_DATABASE_URL || "postgresql://postgres:postgres@127.0.0.1:5432/skyview_test?schema=public",
      DATABASE_PROVIDER: "postgresql",
    },
    testTimeout: 20000,
    hookTimeout: 20000,
    // All backend test files share one seeded SQLite database, so they must not run concurrently.
    fileParallelism: false,
  },
});
