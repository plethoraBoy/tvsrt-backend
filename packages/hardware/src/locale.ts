/**
 * Hardware reuses the canonical shared catalog and translation helpers. This
 * module only keeps the historical import path stable for adapters.
 */
export { resolveLocale, translate, type Locale } from "../../shared/src/i18n";
