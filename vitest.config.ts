import { defineConfig } from "vitest/config";
import path from "node:path";

const root = path.resolve(__dirname);

export default defineConfig({
  resolve: {
    alias: {
      "@restaurant-pos/configuration": path.resolve(root, "packages/configuration/src/index.ts"),
      "@restaurant-pos/shared": path.resolve(root, "packages/shared/src/index.ts"),
      "@restaurant-pos/validation": path.resolve(root, "packages/validation/src/index.ts"),
      "@restaurant-pos/business-logic": path.resolve(root, "packages/business-logic/src/index.ts"),
      "@restaurant-pos/pos-core": path.resolve(root, "packages/pos-core/src/index.ts"),
      "@restaurant-pos/brand": path.resolve(root, "packages/brand/src/index.ts"),
      "@restaurant-pos/hardware": path.resolve(root, "packages/hardware/src/index.ts"),
      "@restaurant-pos/receipts": path.resolve(root, "packages/receipts/src/index.ts"),
      "@restaurant-pos/ui": path.resolve(root, "packages/ui/src/index.ts"),
      "@restaurant-pos/api-client": path.resolve(root, "packages/api-client/src/index.ts"),
    },
  },
  test: {
    env: {
      DATABASE_URL:
        process.env.TEST_DATABASE_URL || "postgresql://postgres:postgres@127.0.0.1:5432/skyview_test?schema=public",
      DATABASE_PROVIDER: "postgresql",
    },
    testTimeout: 20000,
    hookTimeout: 20000,
    fileParallelism: false,
    environmentMatchGlobs: [["packages/ui/**/*.tsx", "jsdom"]],
    globals: true,
  },
});