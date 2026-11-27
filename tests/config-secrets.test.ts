import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ENV_KEYS = [
  "NODE_ENV",
  "JWT_SECRET",
  "JWT_REFRESH_SECRET",
  "CORS_ORIGIN",
  "SWAGGER_ENABLED",
  "RATE_LIMIT_MAX",
] as const;
type EnvKey = (typeof ENV_KEYS)[number];

const savedEnv = new Map<EnvKey, string | undefined>();

function setEnv(values: Partial<Record<EnvKey, string | undefined>>) {
  for (const [key, value] of Object.entries(values) as [EnvKey, string | undefined][]) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

const productionEnv = {
  NODE_ENV: "production",
  CORS_ORIGIN: "https://pos.example.com",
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

describe("B-02 production JWT secrets", () => {
  it("throws from both config modules when the access secret is missing", async () => {
    setEnv({ ...productionEnv, JWT_SECRET: "", JWT_REFRESH_SECRET: "a-strong-refresh-secret" });
    const { default: configuration } = await import("../src/nest/config/configuration.js");

    expect(() => configuration()).toThrow(/JWT_SECRET/);
    await expect(import("../src/config.js")).rejects.toThrow(/JWT_SECRET/);
  });

  it("throws from both config modules when the refresh secret is missing", async () => {
    setEnv({ ...productionEnv, JWT_SECRET: "a-strong-access-secret", JWT_REFRESH_SECRET: "" });
    const { default: configuration } = await import("../src/nest/config/configuration.js");

    expect(() => configuration()).toThrow(/JWT_REFRESH_SECRET/);
    await expect(import("../src/config.js")).rejects.toThrow(/JWT_REFRESH_SECRET/);
  });

  it("rejects identical access and refresh secrets", async () => {
    setEnv({ ...productionEnv, JWT_SECRET: "shared-secret", JWT_REFRESH_SECRET: "shared-secret" });
    const { default: configuration } = await import("../src/nest/config/configuration.js");

    expect(() => configuration()).toThrow(/must be different/i);
    await expect(import("../src/config.js")).rejects.toThrow(/must be different/i);
  });

  it.each([
    ["dev-secret", "dev-refresh"],
    ["change-me-super-secret", "change-me-refresh-secret"],
    [
      "local-development-secret-do-not-use-in-production",
      "local-development-refresh-secret-do-not-use-in-production",
    ],
  ])("rejects placeholder pair %s / %s", async (jwtSecret, jwtRefreshSecret) => {
    setEnv({ ...productionEnv, JWT_SECRET: jwtSecret, JWT_REFRESH_SECRET: jwtRefreshSecret });
    const { default: configuration } = await import("../src/nest/config/configuration.js");

    expect(() => configuration()).toThrow(/placeholder/i);
    await expect(import("../src/config.js")).rejects.toThrow(/placeholder/i);
  });

  it.each(["development", "test"])("keeps the legacy fallbacks in %s", async (NODE_ENV) => {
    setEnv({ NODE_ENV, JWT_SECRET: "", JWT_REFRESH_SECRET: "", CORS_ORIGIN: "" });
    const { config } = await import("../src/config.js");
    const { default: configuration } = await import("../src/nest/config/configuration.js");
    const nestConfig = configuration();

    expect(config.jwtSecret).toBe("dev-secret");
    expect(config.jwtRefreshSecret).toBe("dev-refresh");
    expect(nestConfig.jwtSecret).toBe(config.jwtSecret);
    expect(nestConfig.jwtRefreshSecret).toBe(config.jwtRefreshSecret);
  });

  it("uses the same explicit secrets in both config modules", async () => {
    setEnv({
      ...productionEnv,
      JWT_SECRET: "generated-access-secret",
      JWT_REFRESH_SECRET: "generated-refresh-secret",
    });
    const { config } = await import("../src/config.js");
    const { default: configuration } = await import("../src/nest/config/configuration.js");
    const nestConfig = configuration();

    expect(nestConfig.jwtSecret).toBe("generated-access-secret");
    expect(nestConfig.jwtRefreshSecret).toBe("generated-refresh-secret");
    expect(nestConfig.jwtSecret).toBe(config.jwtSecret);
    expect(nestConfig.jwtRefreshSecret).toBe(config.jwtRefreshSecret);
  });
});
