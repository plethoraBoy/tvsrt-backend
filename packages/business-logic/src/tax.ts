import type { TaxBreakdownMinor, TaxRule } from "@restaurant-pos/types";
import { allocateByWeights } from "./money";

function activeWeights(rule: TaxRule): [number, number] {
  return rule.interState ? [rule.igstRate, 0] : [rule.cgstRate, rule.sgstRate];
}

function totalRate(rule: TaxRule): number {
  return rule.interState ? rule.igstRate : rule.cgstRate + rule.sgstRate;
}

/**
 * Calculates GST in integer paise.
 * EXCLUSIVE: `amountMinor` is the pre-tax value.
 * INCLUSIVE: `amountMinor` is the gross value and `taxableMinor` is the extracted net value.
 */
export function calculateTax(amountMinor: number, rule: TaxRule): TaxBreakdownMinor {
  if (!Number.isInteger(amountMinor) || amountMinor < 0) throw new Error("tax.invalidAmount");
  if (totalRate(rule) < 0) throw new Error("tax.invalidRate");

  let grossMinor = amountMinor;
  let taxableMinor = amountMinor;
  let totalTaxMinor = 0;

  if (totalRate(rule) > 0) {
    if (rule.mode === "INCLUSIVE") {
      taxableMinor = Math.round((amountMinor * 10000) / (10000 + totalRate(rule) * 100));
      totalTaxMinor = amountMinor - taxableMinor;
    } else {
      totalTaxMinor = Math.round((amountMinor * totalRate(rule) * 100) / 10000);
    }
  }

  const [first, second] = allocateByWeights(totalTaxMinor, activeWeights(rule));
  const cgstMinor = rule.interState ? 0 : (first ?? 0);
  const sgstMinor = rule.interState ? 0 : (second ?? 0);
  const igstMinor = rule.interState ? (first ?? 0) : 0;

  return {
    taxableMinor: rule.mode === "INCLUSIVE" ? taxableMinor : grossMinor,
    cgstMinor,
    sgstMinor,
    igstMinor,
    totalTaxMinor
  };
}

export function effectiveTaxRate(rule: TaxRule): number {
  return totalRate(rule);
}
