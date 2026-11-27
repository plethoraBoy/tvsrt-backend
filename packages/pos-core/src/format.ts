/** Locale tags used by the three POS clients. */
export function moneyLocale(locale: string): string {
  return locale.startsWith("ta") ? "ta-IN" : "en-IN";
}

/** Format integer minor units as a localized currency string. */
export function formatMinor(amountMinor: number, locale = "en"): string {
  const value = (Number.isFinite(amountMinor) ? amountMinor : 0) / 100;
  return new Intl.NumberFormat(moneyLocale(locale), {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

/** Convert a user-entered rupee amount into clamped integer minor units. */
export function parseRupeesToMinor(value: string | number): number {
  const numeric = typeof value === "number" ? value : Number(String(value).replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(numeric) || numeric < 0) return 0;
  return Math.round(numeric * 100);
}

/** Display an integer minor amount as a plain rupee input value. */
export function minorToRupeeInput(amountMinor: number): string {
  return ((Number.isFinite(amountMinor) ? amountMinor : 0) / 100).toFixed(2);
}
