import en from "../../../../restaurant-pos/packages/shared/src/locales/en.json";
import ta from "../../../../restaurant-pos/packages/shared/src/locales/ta.json";

export type Locale = "en" | "ta";

export const LOCALE_COOKIE = "NEXT_LOCALE";

const MESSAGES: Record<Locale, Record<string, unknown>> = {
  en: en as Record<string, unknown>,
  ta: ta as Record<string, unknown>,
};

export type ApiErrorCode =
  | "internal"
  | "badRequest"
  | "unauthorized"
  | "forbidden"
  | "notFound"
  | "conflict"
  | "validationFailed"
  | "dbOutdated";

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "ta";
}

/** Stable, client-facing error code derived from an HTTP status. */
export function codeForStatus(status: number): ApiErrorCode {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "notFound";
  if (status === 409) return "conflict";
  if (status === 422) return "validationFailed";
  if (status >= 400 && status < 500) return "badRequest";
  return "internal";
}

export function resolveLocale(value: unknown, fallback: Locale = "en"): Locale {
  const text = Array.isArray(value) ? value[0] : value;
  const normalized = typeof text === "string" ? text.trim().toLowerCase() : "";
  if (normalized.startsWith("ta")) return "ta";
  if (normalized.startsWith("en")) return "en";
  return fallback;
}

function lookup(messages: Record<string, unknown>, key: string): unknown {
  return key.split(".").reduce<unknown>((value, segment) => {
    if (typeof value === "object" && value !== null && segment in value) {
      return (value as Record<string, unknown>)[segment];
    }
    return undefined;
  }, messages);
}

function interpolate(text: string, params?: Record<string, string | number>): string {
  if (!params) return text;
  return Object.entries(params).reduce(
    (result, [key, value]) => result.split(`{${key}}`).join(String(value)),
    text
  );
}

/** Local adapter over the canonical shared catalog; backend only ever renders server text. */
export function translate(locale: Locale, key: string, params?: Record<string, string | number>): string {
  const value = lookup(MESSAGES[locale], key) ?? lookup(MESSAGES.en, key);
  return interpolate(typeof value === "string" ? value : key, params);
}

export interface LocaleRequest {
  headers?: Record<string, unknown>;
  cookies?: Record<string, unknown>;
  query?: Record<string, unknown>;
}

function readCookie(header: unknown): string | undefined {
  if (typeof header !== "string") return undefined;
  const entry = header.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${LOCALE_COOKIE}=`));
  return entry?.slice(LOCALE_COOKIE.length + 1);
}

/** Query parameter, locale cookie, then Accept-Language; always defaults to English. */
export function resolveRequestLocale(request?: LocaleRequest | null, query?: Record<string, unknown>): Locale {
  const source = query ?? request?.query ?? {};
  const queryLocale = resolveLocale(source.locale, "en");
  if (source.locale !== undefined && (queryLocale === "ta" || String(source.locale).trim().toLowerCase().startsWith("en"))) {
    return queryLocale;
  }

  if (request?.cookies) {
    const cookieLocale = resolveLocale(request.cookies[LOCALE_COOKIE], "en");
    if (request.cookies[LOCALE_COOKIE] !== undefined) return cookieLocale;
  }
  const cookie = readCookie(request?.headers?.cookie);
  if (cookie !== undefined) return resolveLocale(cookie);

  return resolveLocale(request?.headers?.["accept-language"]);
}
