import { execSync } from "child_process";
import path from "path";

/**
 * Tests run against PostgreSQL, the same engine as production/Supabase.
 * The legacy SQLite migration chain cannot be applied to the PostgreSQL
 * schema, so the test database is created from the authoritative schema with
 * `prisma db push`. Never point TEST_DATABASE_URL at production.
 */
const backendRoot = path.resolve(__dirname, "../..");
const testDatabaseUrl =
  process.env.TEST_DATABASE_URL || "postgresql://postgres:postgres@127.0.0.1:5432/skyview_test?schema=public";

if (!testDatabaseUrl.includes("skyview_test")) {
  throw new Error("TEST_DATABASE_URL must point to a dedicated skyview_test database, never production");
}

const env = {
  ...process.env,
  NODE_ENV: "test",
  DATABASE_PROVIDER: "postgresql",
  DATABASE_URL: testDatabaseUrl,
  DIRECT_URL: testDatabaseUrl,
};
const commandOptions = { cwd: backendRoot, env, stdio: "inherit" as const, shell: true };

try {
  execSync("yarn prisma db push --force-reset --skip-generate --accept-data-loss", commandOptions);
} catch {
  throw new Error(
    "Could not create the PostgreSQL test database. Start PostgreSQL locally (or set TEST_DATABASE_URL) " +
      "with a dedicated skyview_test database before running backend tests.",
  );
}
execSync("yarn tsx prisma/seed.ts", commandOptions);

console.log("PostgreSQL test database ready");
