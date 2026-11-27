/**
 * Shared runtime configuration resolution.
 *
 * The legacy Express config module and the NestJS ConfigModule factory both
 * consume this file so production validation cannot drift between the two
 * entrypoints. This module is intentionally side-effect free: loading .env is
 * the responsibility of the entrypoint, never of the validator.
 */

export const DEFAULT_PORT = 4000;
export const DEFAULT_RATE_LIMIT_MAX = 1000;
// Local dev runs full 39-state browser audits and E2E suites against one gateway.
// Keep the production default strict, but avoid drowning dev in 429s.
export const DEV_RATE_LIMIT_MAX = 100000;
export const DEV_JWT_SECRET = "dev-secret";
export const DEV_JWT_REFRESH_SECRET = "dev-refresh";
export const DEV_CORS_ORIGIN = "http://localhost:3000";

const LOCALHOST_FALLBACK_ORIGINS = new Set([
  DEV_CORS_ORIGIN,
  "http://127.0.0.1:3000",
]);

const PLACEHOLDER_SECRET_VALUES = new Set([
  DEV_JWT_SECRET,
  DEV_JWT_REFRESH_SECRET,
  "secret",
  "refresh",
  "refresh-secret",
  "change-me",
  "change-me-secret",
  "change-me-super-secret",
  "change-me-refresh-secret",
  "changeme",
  "changemesecret",
  "changeme-refresh-secret",
  "placeholder",
  "your-secret",
  "your-refresh-secret",
  "local-development-secret-do-not-use-in-production",
  "local-development-refresh-secret-do-not-use-in-production",
]);

export interface JwtSecrets {
  jwtSecret: string;
  jwtRefreshSecret: string;
}

export interface MailConfig {
  user: string;
  pass: string;
  from: string;
}

export interface RuntimeConfig extends JwtSecrets {
  port: number;
  corsOrigin: string;
  databaseUrl?: string;
  redisUrl?: string;
  swaggerEnabled: boolean;
  rateLimitMax: number;
  mail?: MailConfig;
  restaurantLanCidrs: string[];
  registeredDeviceIds: string[];
}

/** Private ranges used when the operator has not pinned exact restaurant networks. */
export const DEFAULT_RESTAURANT_LAN_CIDRS = [
  "127.0.0.1/32",
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
];

/** Comma-separated CIDR list for floor-staff access. */
export function resolveRestaurantLanCidrs(env: NodeJS.ProcessEnv = process.env): string[] {
  const configured = (env.RESTAURANT_LAN_CIDRS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return configured.length ? [...new Set(configured)] : [...DEFAULT_RESTAURANT_LAN_CIDRS];
}

/** Comma-separated registered floor-staff device IDs; empty means header required but unrestricted. */
export function resolveRegisteredDeviceIds(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.RESTAURANT_DEVICE_IDS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function isProductionEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.NODE_ENV ?? "").trim().toLowerCase() === "production";
}

function isMissing(value: string | undefined): boolean {
  return !value || value.trim().length === 0;
}

function isPlaceholderSecret(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    PLACEHOLDER_SECRET_VALUES.has(normalized) ||
    normalized.includes("change-me") ||
    normalized.includes("changeme") ||
    normalized.includes("placeholder") ||
    normalized.includes("do-not-use-in-production")
  );
}

export function resolveJwtSecrets(env: NodeJS.ProcessEnv = process.env): JwtSecrets {
  const jwtSecret = env.JWT_SECRET ?? "";
  const jwtRefreshSecret = env.JWT_REFRESH_SECRET ?? "";

  if (!isProductionEnvironment(env)) {
    return {
      jwtSecret: jwtSecret || DEV_JWT_SECRET,
      jwtRefreshSecret: jwtRefreshSecret || DEV_JWT_REFRESH_SECRET,
    };
  }

  const problems: string[] = [];
  if (isMissing(jwtSecret)) problems.push("JWT_SECRET is required");
  if (isMissing(jwtRefreshSecret)) problems.push("JWT_REFRESH_SECRET is required");
  if (!isMissing(jwtSecret) && isPlaceholderSecret(jwtSecret)) {
    problems.push("JWT_SECRET is still a development/placeholder value");
  }
  if (!isMissing(jwtRefreshSecret) && isPlaceholderSecret(jwtRefreshSecret)) {
    problems.push("JWT_REFRESH_SECRET is still a development/placeholder value");
  }
  if (!isMissing(jwtSecret) && !isMissing(jwtRefreshSecret) && jwtSecret.trim() === jwtRefreshSecret.trim()) {
    problems.push("JWT_SECRET and JWT_REFRESH_SECRET must be different");
  }

  if (problems.length) {
    throw new Error(
      `Invalid production JWT configuration: ${problems.join("; ")}. ` +
        "Provide distinct, non-placeholder JWT_SECRET and JWT_REFRESH_SECRET environment variables.",
    );
  }

  return { jwtSecret, jwtRefreshSecret };
}

const DEV_CORS_ORIGINS = [
  DEV_CORS_ORIGIN,
  "http://127.0.0.1:3000",
  "http://localhost:8081",
  "http://127.0.0.1:8081",
  "http://localhost:19006",
  "http://127.0.0.1:19006",
];

/** Comma-separated origins are supported for web and mobile-web clients. */
export function resolveCorsOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const corsOrigin = env.CORS_ORIGIN ?? "";
  if (!isMissing(corsOrigin)) {
    // Prisma/ConfigModule may have loaded a committed .env before this runs;
    // never accept its localhost fallback as the production CORS policy.
    const origins = corsOrigin
      .split(",")
      .map((origin) => origin.trim().replace(/\/+$/, ""))
      .filter(Boolean);
    if (!origins.length) throw new Error("CORS_ORIGIN must contain at least one origin.");
    if (isProductionEnvironment(env) && origins.some((origin) => LOCALHOST_FALLBACK_ORIGINS.has(origin.toLowerCase()))) {
      throw new Error(
        "CORS_ORIGIN is required in production and must not use the localhost fallback. Set it to the explicit frontend origin.",
      );
    }
    return isProductionEnvironment(env) ? origins : [...new Set([...origins, ...DEV_CORS_ORIGINS])];
  }
  if (isProductionEnvironment(env)) {
    throw new Error(
      "CORS_ORIGIN is required in production. Set it to the explicit frontend origin instead of relying on the localhost fallback.",
    );
  }
  return DEV_CORS_ORIGINS;
}

/** Primary origin, for consumers that accept a single value (for example sockets). */
export function resolveCorsOrigin(env: NodeJS.ProcessEnv = process.env): string {
  return resolveCorsOrigins(env)[0];
}

/**
 * The checked-in schema is SQLite, but production deployments can generate a
 * PostgreSQL client from `database/schema.postgres.prisma`. When they declare
 * `DATABASE_PROVIDER=postgresql`, honour the documented `POSTGRES_URL` instead
 * of ignoring it. Nothing is written back to `process.env`, so the SQLite test
 * flow and Prisma CLI (which still reads DATABASE_URL) are unchanged.
 */
export function resolveDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const provider = (env.DATABASE_PROVIDER ?? "").trim().toLowerCase();
  const postgresUrl = env.POSTGRES_URL?.trim();
  if ((provider === "postgresql" || provider === "postgres") && postgresUrl) return postgresUrl;
  return env.DATABASE_URL;
}

export function resolveSwaggerEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = env.SWAGGER_ENABLED ?? "";
  if (isProductionEnvironment(env)) {
    const normalized = value.trim().toLowerCase();
    return normalized === "true" || normalized === "1";
  }
  // Preserve the historical dev/test behaviour: docs are on unless explicitly "false".
  return value !== "false";
}

export function resolveRateLimitMax(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.RATE_LIMIT_MAX;
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return isProductionEnvironment(env) ? DEFAULT_RATE_LIMIT_MAX : DEV_RATE_LIMIT_MAX;
}

/** Gmail SMTP is optional at startup; password reset fails soft when missing. */
export function resolveMailConfig(env: NodeJS.ProcessEnv = process.env): MailConfig | undefined {
  const user = env.GMAIL_USER?.trim();
  const pass = env.GMAIL_PASS?.trim();
  if (!user || !pass) return undefined;
  return { user, pass, from: env.MAIL_FROM?.trim() || user };
}

export function resolveRuntimeConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const secrets = resolveJwtSecrets(env);
  return {
    port: Number(env.PORT || DEFAULT_PORT),
    ...secrets,
    corsOrigin: resolveCorsOrigin(env),
    databaseUrl: resolveDatabaseUrl(env),
    redisUrl: env.REDIS_URL,
    swaggerEnabled: resolveSwaggerEnabled(env),
    rateLimitMax: resolveRateLimitMax(env),
    mail: resolveMailConfig(env),
    restaurantLanCidrs: resolveRestaurantLanCidrs(env),
    registeredDeviceIds: resolveRegisteredDeviceIds(env),
  };
}
