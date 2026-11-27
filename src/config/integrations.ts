/**
 * Environment-driven registry for optional external integrations.
 *
 * This module is side-effect free and safe to import from tests. Everything is
 * disabled by default: record-and-confirm payment and wa.me share flows remain
 * the product behavior until an operator explicitly enables a provider.
 */

const PLACEHOLDER_VALUES = new Set([
  "change-me",
  "changeme",
  "placeholder",
  "your-secret",
  "example",
  "none",
  "todo",
]);

export interface WhatsAppIntegrationConfig {
  enabled: boolean;
  apiVersion: string;
  baseUrl: string;
  phoneNumberId?: string;
  businessAccountId?: string;
  accessToken?: string;
  appSecret?: string;
  webhookVerifyToken?: string;
  templateNamespace?: string;
  defaultLocale: string;
}

export interface PaymentsIntegrationConfig {
  enabled: boolean;
  provider: string;
  baseUrl?: string;
  merchantId?: string;
  apiKey?: string;
  apiSecret?: string;
  webhookSecret?: string;
  webhookToleranceSeconds: number;
  currency: string;
  timeoutMs: number;
  maxAttempts: number;
  captureMode: "manual" | "automatic";
}

export interface IntegrationFrameworkConfig {
  enabled: boolean;
  auditEnabled: boolean;
  outboxEnabled: boolean;
  retryMaxAttempts: number;
  retryBaseMs: number;
  retryMaxMs: number;
  eventDedupTtlSeconds: number;
  webhookPublicBaseUrl?: string;
  whatsapp: WhatsAppIntegrationConfig;
  payments: PaymentsIntegrationConfig;
}

export interface IntegrationStatus {
  enabled: boolean;
  auditEnabled: boolean;
  outboxEnabled: boolean;
  retry: { maxAttempts: number; baseMs: number; maxMs: number };
  webhookPublicBaseUrl?: string;
  whatsapp: {
    enabled: boolean;
    configured: boolean;
    provider: "cloud-api" | "none";
    apiVersion: string;
    defaultLocale: string;
    hasWebhookSecret: boolean;
  };
  payments: {
    enabled: boolean;
    configured: boolean;
    provider: string;
    currency: string;
    captureMode: "manual" | "automatic";
    hasWebhookSecret: boolean;
  };
}

function normalized(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

function flag(env: NodeJS.ProcessEnv, key: string, fallback = false): boolean {
  const value = normalized(env, key)?.toLowerCase();
  if (!value) return fallback;
  return value === "true" || value === "1" || value === "yes";
}

function positiveInt(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const parsed = Number(normalized(env, key));
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  const lower = value.toLowerCase();
  return PLACEHOLDER_VALUES.has(lower) || lower.includes("change-me") || lower.includes("changeme") || lower.includes("placeholder");
}

function requireValue(name: string, value: string | undefined, problems: string[]): string {
  if (isPlaceholder(value)) problems.push(`${name} is required`);
  return value ?? "";
}

/**
 * Resolves integration settings and validates opt-in providers. Validation is
 * intentionally strict whenever a provider is enabled, regardless of NODE_ENV:
 * a half-configured external integration is never safer than a disabled one.
 */
export function resolveIntegrationConfig(env: NodeJS.ProcessEnv = process.env): IntegrationFrameworkConfig {
  const globallyEnabled = flag(env, "INTEGRATIONS_ENABLED");
  const whatsappEnabled = globallyEnabled && flag(env, "WHATSAPP_ENABLED");
  const paymentsEnabled = globallyEnabled && flag(env, "PAYMENTS_ENABLED");
  const problems: string[] = [];

  const whatsapp: WhatsAppIntegrationConfig = {
    enabled: whatsappEnabled,
    apiVersion: normalized(env, "WHATSAPP_API_VERSION") ?? "v21.0",
    baseUrl: normalized(env, "WHATSAPP_BASE_URL") ?? "https://graph.facebook.com",
    phoneNumberId: normalized(env, "WHATSAPP_PHONE_NUMBER_ID"),
    businessAccountId: normalized(env, "WHATSAPP_BUSINESS_ACCOUNT_ID"),
    accessToken: normalized(env, "WHATSAPP_ACCESS_TOKEN"),
    appSecret: normalized(env, "WHATSAPP_APP_SECRET"),
    webhookVerifyToken: normalized(env, "WHATSAPP_WEBHOOK_VERIFY_TOKEN"),
    templateNamespace: normalized(env, "WHATSAPP_TEMPLATE_NAMESPACE"),
    defaultLocale: normalized(env, "WHATSAPP_DEFAULT_LOCALE") ?? "en",
  };
  if (whatsappEnabled) {
    requireValue("WHATSAPP_PHONE_NUMBER_ID", whatsapp.phoneNumberId, problems);
    requireValue("WHATSAPP_ACCESS_TOKEN", whatsapp.accessToken, problems);
    requireValue("WHATSAPP_APP_SECRET", whatsapp.appSecret, problems);
    requireValue("WHATSAPP_WEBHOOK_VERIFY_TOKEN", whatsapp.webhookVerifyToken, problems);
  }

  const configuredProvider = normalized(env, "PAYMENTS_PROVIDER")?.toLowerCase() ?? "none";
  const captureMode = normalized(env, "PAYMENTS_CAPTURE_MODE")?.toLowerCase() === "automatic" ? "automatic" : "manual";
  const payments: PaymentsIntegrationConfig = {
    enabled: paymentsEnabled,
    provider: configuredProvider,
    baseUrl: normalized(env, "PAYMENTS_PROVIDER_BASE_URL"),
    merchantId: normalized(env, "PAYMENTS_MERCHANT_ID"),
    apiKey: normalized(env, "PAYMENTS_API_KEY"),
    apiSecret: normalized(env, "PAYMENTS_API_SECRET"),
    webhookSecret: normalized(env, "PAYMENTS_WEBHOOK_SECRET"),
    webhookToleranceSeconds: positiveInt(env, "PAYMENTS_WEBHOOK_TOLERANCE_SECONDS", 300),
    currency: normalized(env, "PAYMENTS_CURRENCY") ?? "INR",
    timeoutMs: positiveInt(env, "PAYMENTS_TIMEOUT_MS", 5000),
    maxAttempts: positiveInt(env, "PAYMENTS_MAX_ATTEMPTS", 5),
    captureMode,
  };
  if (paymentsEnabled) {
    if (configuredProvider === "none" || isPlaceholder(configuredProvider)) {
      problems.push("PAYMENTS_PROVIDER must name an implemented adapter");
    }
    requireValue("PAYMENTS_PROVIDER_BASE_URL", payments.baseUrl, problems);
    requireValue("PAYMENTS_MERCHANT_ID", payments.merchantId, problems);
    requireValue("PAYMENTS_API_KEY", payments.apiKey, problems);
    requireValue("PAYMENTS_API_SECRET", payments.apiSecret, problems);
    requireValue("PAYMENTS_WEBHOOK_SECRET", payments.webhookSecret, problems);
  }

  if (problems.length) {
    throw new Error(`Invalid integration configuration: ${problems.join("; ")}. Disable the integration or provide valid settings.`);
  }

  return {
    enabled: globallyEnabled,
    auditEnabled: flag(env, "INTEGRATION_AUDIT_ENABLED", true),
    outboxEnabled: flag(env, "INTEGRATION_OUTBOX_ENABLED"),
    retryMaxAttempts: positiveInt(env, "INTEGRATION_RETRY_MAX_ATTEMPTS", 5),
    retryBaseMs: positiveInt(env, "INTEGRATION_RETRY_BASE_MS", 1000),
    retryMaxMs: positiveInt(env, "INTEGRATION_RETRY_MAX_MS", 60000),
    eventDedupTtlSeconds: positiveInt(env, "INTEGRATION_EVENT_DEDUP_TTL_SECONDS", 86400),
    webhookPublicBaseUrl: normalized(env, "WEBHOOK_PUBLIC_BASE_URL"),
    whatsapp,
    payments,
  };
}

/** Secret-free view for authenticated operators. */
export function integrationStatus(config: IntegrationFrameworkConfig): IntegrationStatus {
  const whatsappConfigured = Boolean(
    config.whatsapp.phoneNumberId &&
      config.whatsapp.accessToken &&
      config.whatsapp.appSecret &&
      config.whatsapp.webhookVerifyToken,
  );
  const paymentsConfigured =
    config.payments.provider !== "none" &&
    Boolean(
      config.payments.baseUrl &&
        config.payments.merchantId &&
        config.payments.apiKey &&
        config.payments.apiSecret &&
        config.payments.webhookSecret,
    );

  return {
    enabled: config.enabled,
    auditEnabled: config.auditEnabled,
    outboxEnabled: config.outboxEnabled,
    retry: {
      maxAttempts: config.retryMaxAttempts,
      baseMs: config.retryBaseMs,
      maxMs: config.retryMaxMs,
    },
    webhookPublicBaseUrl: config.webhookPublicBaseUrl,
    whatsapp: {
      enabled: config.whatsapp.enabled,
      configured: whatsappConfigured,
      provider: whatsappConfigured ? "cloud-api" : "none",
      apiVersion: config.whatsapp.apiVersion,
      defaultLocale: config.whatsapp.defaultLocale,
      hasWebhookSecret: Boolean(config.whatsapp.appSecret),
    },
    payments: {
      enabled: config.payments.enabled,
      configured: paymentsConfigured,
      provider: paymentsConfigured ? config.payments.provider : "none",
      currency: config.payments.currency,
      captureMode: config.payments.captureMode,
      hasWebhookSecret: Boolean(config.payments.webhookSecret),
    },
  };
}
