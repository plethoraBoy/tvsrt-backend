import type { Locale } from "@restaurant-pos/configuration";
import en from "./locales/en.json";

export type { Locale } from "@restaurant-pos/configuration";
import ta from "./locales/ta.json";

export type Messages = typeof en;
export const MESSAGES: Record<Locale, Messages> = { en, ta: ta as Messages };

type LeafPaths<T> = T extends string
  ? never
  : {
      [K in keyof T & string]: T[K] extends string ? K : `${K}.${LeafPaths<T[K]>}`;
    }[keyof T & string];

/** Every dotted path that resolves to a translated string. */
export type TranslationKey = LeafPaths<Messages>;

/** Cookie read by the web locale middleware and shared by all clients. */
export const LOCALE_COOKIE = "NEXT_LOCALE";
/** Storage key used by native, desktop and legacy web clients. */
export const LOCALE_STORAGE_KEY = "pos.locale";

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "ta";
}

/** Accepts `en`, `en-IN`, `ta`, `ta-IN`, browser headers and stored values. */
export function resolveLocale(value: string | null | undefined, fallback: Locale = "en"): Locale {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return fallback;
  if (normalized.startsWith("ta")) return "ta";
  if (normalized.startsWith("en")) return "en";
  return fallback;
}

/** IANA time zone used by the restaurant for consistent date/time formatting. */
export const POS_TIME_ZONE = "Asia/Kolkata";

/** BCP 47 tag used by Intl formatters on every platform. */
export function intlLocale(locale: Locale): string {
  return locale === "ta" ? "ta-IN" : "en-IN";
}

/** Endonym from the shared catalog (`English` / `தமிழ்`). */
export function localeDisplayName(locale: Locale): string {
  return MESSAGES[locale].languages[locale];
}

export function interpolate(text: string, params?: Record<string, string | number>): string {
  if (!params) return text;
  let result = text;
  for (const [key, replacement] of Object.entries(params)) {
    result = result.split(`{${key}}`).join(String(replacement));
  }
  return result;
}

function lookup(messages: Messages, key: string): unknown {
  return key.split(".").reduce<unknown>((value, segment) => {
    if (typeof value === "object" && value !== null && segment in value) {
      return (value as Record<string, unknown>)[segment];
    }
    return undefined;
  }, messages);
}

/**
 * Single translation implementation for every client. The English catalog is
 * the fallback so a missing Tamil value can never render a raw key.
 */
export function translate(
  locale: Locale,
  key: TranslationKey | (string & {}),
  params?: Record<string, string | number>,
): string {
  const value = lookup(MESSAGES[locale], key) ?? lookup(MESSAGES.en, key);
  return interpolate(typeof value === "string" ? value : key, params);
}

export function formatNumber(value: number, locale: Locale, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(intlLocale(locale), options).format(value);
}

export function formatCurrency(value: number, locale: Locale): string {
  return formatNumber(value, locale, {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatDateTime(value: string | number | Date, locale: Locale, options?: Intl.DateTimeFormatOptions): string {
  const dateTimeOptions = { timeZone: POS_TIME_ZONE, ...(options ?? { dateStyle: "medium", timeStyle: "short" }) };
  return new Intl.DateTimeFormat(intlLocale(locale), dateTimeOptions).format(
    value instanceof Date ? value : new Date(value),
  );
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
}

function readCode(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const code = value.trim();
  return code || undefined;
}

function readStatus(value: unknown): number | undefined {
  const status = typeof value === "number" ? value : Number(value);
  return Number.isFinite(status) && status >= 400 ? status : undefined;
}

/**
 * Converts an API/network error into a localized, user-safe message.
 *
 * Backend free text is deliberately ignored: it is written in the server's
 * language and can contain implementation details. Clients use the stable
 * `code` emitted by the API, with the HTTP status as a fallback.
 */
export function resolveApiMessage(locale: Locale, error: unknown): string {
  const direct = asRecord(error);
  const response = asRecord(direct?.response);
  const body = asRecord(response?.data);
  // This repo's ApiError keeps the backend response body in `payload`, while
  // axios-like errors expose it under `response.data`. Prefer the backend code
  // over the generic API_ERROR/NETWORK_ERROR code on the outer error object.
  const payload = asRecord(direct?.payload);
  const code = readCode(body?.code) ?? readCode(payload?.code) ?? readCode(body?.error) ?? readCode(direct?.code);
  const status =
    readStatus(body?.statusCode) ??
    readStatus(response?.status) ??
    readStatus(payload?.statusCode) ??
    readStatus(payload?.status) ??
    readStatus(direct?.statusCode) ??
    readStatus(direct?.status);

  if (
    code === "ERR_NETWORK" ||
    code === "ECONNABORTED" ||
    code === "ECONNRESET" ||
    code === "NETWORK_ERROR"
  ) {
    return translate(locale, "api.errors.network");
  }
  if (code === "TIMEOUT") return translate(locale, "api.errors.timeout");

  if (code) {
    const key = `api.errors.${code}`;
    if (typeof lookup(MESSAGES.en, key) === "string") return translate(locale, key as TranslationKey);
    if (code.startsWith("validation.") && typeof lookup(MESSAGES.en, code) === "string") {
      return translate(locale, code as TranslationKey);
    }
  }

  switch (status) {
    case 400:
      return translate(locale, "api.errors.badRequest");
    case 401:
      return translate(locale, "api.errors.unauthorized");
    case 403:
      return translate(locale, "api.errors.forbidden");
    case 404:
      return translate(locale, "api.errors.notFound");
    case 409:
      return translate(locale, "api.errors.conflict");
    case 422:
      return translate(locale, "api.errors.validationFailed");
    default:
      return translate(locale, "api.errors.internal");
  }
}
