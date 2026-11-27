import type { MoneyMinor } from "@restaurant-pos/types";

export function decimalToMinor(value: string | number): MoneyMinor {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("money.nonFinite");
    if (value < 0) throw new Error("money.negative");
    return Math.round((value + Number.EPSILON) * 100);
  }

  const normalized = value.trim().replace(/,/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) throw new Error("money.invalid");
  const [whole = "0", fraction = ""] = normalized.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export function minorToDecimal(value: MoneyMinor): string {
  if (!Number.isInteger(value)) throw new Error("money.nonInteger");
  const sign = value < 0 ? "-" : "";
  const absolute = Math.abs(value);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

export function formatMoneyMinor(
  value: MoneyMinor,
  options: { locale?: string; currency?: string } = {}
): string {
  const { locale = "en-IN", currency = "INR" } = options;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value / 100);
}

/** Largest-remainder allocation so integer components always sum to the original amount. */
export function allocateByWeights(total: number, weights: number[]): number[] {
  if (total <= 0 || weights.length === 0) return weights.map(() => 0);
  const weightSum = weights.reduce((sum, weight) => sum + Math.max(0, weight), 0);
  if (weightSum <= 0) return weights.map(() => 0);

  const exact = weights.map((weight) => (total * Math.max(0, weight)) / weightSum);
  const result = exact.map(Math.floor);
  let remaining = total - result.reduce((sum, value) => sum + value, 0);

  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);

  for (const { index } of order) {
    if (remaining <= 0) break;
    result[index] = (result[index] ?? 0) + 1;
    remaining -= 1;
  }
  return result;
}
