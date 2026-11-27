import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ENV_KEYS = [
  "NODE_ENV",
  "JWT_SECRET",
  "JWT_REFRESH_SECRET",
  "CORS_ORIGIN",
  "SWAGGER_ENABLED",
  "RATE_LIMIT_MAX",
  "DATABASE_PROVIDER",
  "DATABASE_URL",
  "POSTGRES_URL",
] as const;
type EnvKey = (typeof ENV_KEYS)[number];

const savedEnv = new Map<EnvKey, string | undefined>();

function setEnv(values: Partial<Record<EnvKey, string | undefined>>) {
  for (const [key, value] of Object.entries(values) as [EnvKey, string | undefined][]) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

const validProductionSecrets = {
  NODE_ENV: "production",
  JWT_SECRET: "a-strong-access-secret",
  JWT_REFRESH_SECRET: "a-strong-refresh-secret",
};

beforeEach(() => {
  savedEnv.clear();
  for (const key of ENV_KEYS) savedEnv.set(key, process.env[key]);
  vi.resetModules();
});

afterEach(() => {
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  savedEnv.clear();
  vi.resetModules();
});

describe("B-07 production config defaults", () => {
  it("requires an explicit CORS origin in production", async () => {
    setEnv({ ...validProductionSecrets, CORS_ORIGIN: "" });
    const { default: configuration } = await import("../src/nest/config/configuration.js");

    expect(() => configuration()).toThrow(/CORS_ORIGIN/);
    await expect(import("../src/config.js")).rejects.toThrow(/CORS_ORIGIN/);
  });

  it("rejects the committed localhost CORS value in production", async () => {
    setEnv({ ...validProductionSecrets, CORS_ORIGIN: "http://localhost:3000" });
    const { default: configuration } = await import("../src/nest/config/configuration.js");

    expect(() => configuration()).toThrow(/localhost fallback/i);
  });

  it.each(["development", "test"])("keeps the localhost CORS fallback in %s", async (NODE_ENV) => {
    setEnv({ NODE_ENV, JWT_SECRET: "", JWT_REFRESH_SECRET: "", CORS_ORIGIN: "" });
    const { default: configuration } = await import("../src/nest/config/configuration.js");
    const { config } = await import("../src/config.js");

    expect(configuration().corsOrigin).toBe("http://localhost:3000");
    expect(config.corsOrigin).toBe("http://localhost:3000");
  });

  it("disables Swagger in production unless explicitly enabled", async () => {
    setEnv({ ...validProductionSecrets, CORS_ORIGIN: "https://pos.example.com", SWAGGER_ENABLED: "" });
    const { default: configuration } = await import("../src/nest/config/configuration.js");

    expect(configuration().swaggerEnabled).toBe(false);

    setEnv({ SWAGGER_ENABLED: "true" });
    expect(configuration().swaggerEnabled).toBe(true);

    setEnv({ SWAGGER_ENABLED: "false" });
    expect(configuration().swaggerEnabled).toBe(false);
  });

  it.each(["development", "test"])("keeps Swagger on by default in %s", async (NODE_ENV) => {
    setEnv({ NODE_ENV, JWT_SECRET: "", JWT_REFRESH_SECRET: "", CORS_ORIGIN: "", SWAGGER_ENABLED: "" });
    const { default: configuration } = await import("../src/nest/config/configuration.js");

    expect(configuration().swaggerEnabled).toBe(true);

    setEnv({ SWAGGER_ENABLED: "false" });
    expect(configuration().swaggerEnabled).toBe(false);
  });

  it("exposes the configured rate limit with a safe fallback", async () => {
    setEnv({ ...validProductionSecrets, CORS_ORIGIN: "https://pos.example.com", RATE_LIMIT_MAX: "250" });
    const { default: configuration } = await import("../src/nest/config/configuration.js");

    expect(configuration().rateLimitMax).toBe(250);

    setEnv({ RATE_LIMIT_MAX: "not-a-number" });
    expect(configuration().rateLimitMax).toBe(1000);
  });

  it("uses a permissive dev limit for local browser audits but honours overrides", async () => {
    setEnv({ NODE_ENV: "development", RATE_LIMIT_MAX: undefined });
    const { default: configuration } = await import("../src/nest/config/configuration.js");

    expect(configuration().rateLimitMax).toBe(100000);

    setEnv({ RATE_LIMIT_MAX: "50" });
    expect(configuration().rateLimitMax).toBe(50);
  });

  it("prefers POSTGRES_URL only for a PostgreSQL provider without mutating env", async () => {
    const postgresUrl = "postgresql://pos:secret@localhost:5432/restaurant_pos?schema=public";
    setEnv({
      NODE_ENV: "test",
      DATABASE_PROVIDER: "postgresql",
      DATABASE_URL: "file:./dev.db",
      POSTGRES_URL: postgresUrl,
    });
    const { resolveDatabaseUrl, resolveRuntimeConfig } = await import("../src/config/runtime.js");

    expect(resolveDatabaseUrl()).toBe(postgresUrl);
    expect(resolveRuntimeConfig().databaseUrl).toBe(postgresUrl);
    expect(process.env.DATABASE_URL).toBe("file:./dev.db");

    setEnv({ DATABASE_PROVIDER: "sqlite" });
    expect(resolveDatabaseUrl()).toBe("file:./dev.db");
  });
});
