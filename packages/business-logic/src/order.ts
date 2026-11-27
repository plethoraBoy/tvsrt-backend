import type { OrderTotals, OrderTotalsInput, TaxBreakdownMinor } from "@restaurant-pos/types";
import { allocateByWeights } from "./money";
import { calculateTax } from "./tax";

function emptyTax(): TaxBreakdownMinor {
  return { taxableMinor: 0, cgstMinor: 0, sgstMinor: 0, igstMinor: 0, totalTaxMinor: 0 };
}

export function calculateOrderTotals(input: OrderTotalsInput): OrderTotals {
  if (input.lines.length === 0) throw new Error("order.linesRequired");

  const rawSubtotals = input.lines.map((line) => line.unitPriceMinor * line.quantity + line.addonTotalMinor);
  if (rawSubtotals.some((value) => !Number.isInteger(value) || value < 0)) throw new Error("order.invalidLineSubtotal");

  const grossSubtotal = rawSubtotals.reduce((sum, value) => sum + value, 0);
  const orderDiscount = input.orderDiscountMinor ?? 0;
  if (orderDiscount > grossSubtotal) throw new Error("order.discountTooHigh");
  const allocatedOrderDiscount = allocateByWeights(orderDiscount, rawSubtotals);

  let subtotalMinor = 0;
  let discountMinor = 0;
  let taxableMinor = 0;
  let cgstMinor = 0;
  let sgstMinor = 0;
  let igstMinor = 0;
  let taxMinor = 0;
  let totalMinor = 0;

  const lines = input.lines.map((line, index) => {
    const lineSubtotalMinor = rawSubtotals[index] ?? 0;
    const lineDiscount = Math.min(lineSubtotalMinor, (line.discountMinor ?? 0) + (allocatedOrderDiscount[index] ?? 0));
    const amountBeforeTax = lineSubtotalMinor - lineDiscount;
    const tax = calculateTax(amountBeforeTax, line.taxRule);
    const lineTotalMinor =
      line.taxRule.mode === "INCLUSIVE" ? amountBeforeTax : amountBeforeTax + tax.totalTaxMinor;

    subtotalMinor += lineSubtotalMinor;
    discountMinor += lineDiscount;
    taxableMinor += tax.taxableMinor;
    cgstMinor += tax.cgstMinor;
    sgstMinor += tax.sgstMinor;
    igstMinor += tax.igstMinor;
    taxMinor += tax.totalTaxMinor;
    totalMinor += lineTotalMinor;

    return {
      input: line,
      line: {
        lineSubtotalMinor,
        lineTotalMinor,
        ...tax
      }
    };
  });

  const serviceChargeMinor = input.serviceChargeMinor ?? 0;
  const deliveryChargeMinor = input.deliveryChargeMinor ?? 0;
  const serviceTaxRule = input.serviceTaxRule ?? input.lines[0]?.taxRule;
  const serviceTax =
    input.serviceChargeTaxable && serviceTaxRule
      ? calculateTax(serviceChargeMinor, serviceTaxRule)
      : emptyTax();

  const serviceTaxable =
    input.serviceChargeTaxable && serviceTaxRule?.mode === "INCLUSIVE" ? false : true;
  const serviceTaxAddedMinor = serviceTaxable ? serviceTax.totalTaxMinor : 0;

  cgstMinor += serviceTax.cgstMinor;
  sgstMinor += serviceTax.sgstMinor;
  igstMinor += serviceTax.igstMinor;
  taxMinor += serviceTax.totalTaxMinor;
  taxableMinor += serviceTax.taxableMinor;
  totalMinor += serviceChargeMinor + serviceTaxAddedMinor + deliveryChargeMinor;

  return {
    lines,
    subtotalMinor,
    discountMinor,
    taxableMinor,
    cgstMinor,
    sgstMinor,
    igstMinor,
    taxMinor,
    serviceChargeMinor,
    deliveryChargeMinor,
    totalMinor
  };
}
