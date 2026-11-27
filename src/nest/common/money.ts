import { Decimal } from "@prisma/client/runtime/library";

export type Numeric = string | number | Decimal;

export const D = (value: Numeric): Decimal => new Decimal(value as Decimal.Value);
export const round2 = (value: Numeric): Decimal => D(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
export const num = (value: Numeric): number => D(value).toNumber();
export const str = (value: Numeric): string => round2(value).toFixed(2);

/** Integer minor units (paise) using banker-safe HALF_UP rounding. */
export function toMinor(value: Numeric): number {
  return D(value).times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

export function fromMinor(value: number): Decimal {
  return new Decimal(value).dividedBy(100);
}

export interface GstLine {
  cgst: Decimal;
  sgst: Decimal;
  igst: Decimal;
  total: Decimal;
}

/** GST split in exact decimal arithmetic. Rate is the total percentage. */
export function calculateGst(amount: Numeric, totalRate: Numeric, interState = false): GstLine {
  const taxable = D(amount);
  const rate = D(totalRate);
  if (taxable.isNegative()) throw new Error("money.negative");
  if (rate.isNegative() || rate.gt(100)) throw new Error("tax.invalidRate");

  const tax = round2(taxable.times(rate).dividedBy(100));
  if (interState) return { cgst: new Decimal(0), sgst: new Decimal(0), igst: tax, total: tax };
  const half = round2(tax.dividedBy(2));
  return { cgst: half, sgst: tax.minus(half), igst: new Decimal(0), total: tax };
}

export interface OrderLineTotals {
  unitPrice: Decimal;
  addonTotal: Decimal;
  quantity: number;
  discount?: Numeric;
  taxRate: Numeric;
  interState?: boolean;
}

export interface OrderTotals {
  subtotal: Decimal;
  discount: Decimal;
  tax: Decimal;
  cgst: Decimal;
  sgst: Decimal;
  igst: Decimal;
  serviceCharge: Decimal;
  deliveryCharge: Decimal;
  total: Decimal;
  lines: Array<{
    subtotal: Decimal;
    discount: Decimal;
    tax: GstLine;
    total: Decimal;
  }>;
}

/** Exact, line-level order totals. All monetary values are Prisma Decimals. */
export function calculateOrderTotals(
  lines: OrderLineTotals[],
  options: { orderDiscount?: Numeric; serviceCharge?: Numeric; deliveryCharge?: Numeric; interState?: boolean } = {}
): OrderTotals {
  if (lines.length === 0) throw new Error("order.linesRequired");

  const orderDiscount = D(options.orderDiscount ?? 0);
  const serviceCharge = D(options.serviceCharge ?? 0);
  const deliveryCharge = D(options.deliveryCharge ?? 0);
  const grossSubtotal = lines.reduce(
    (sum, line) => sum.plus(line.unitPrice.plus(line.addonTotal).times(line.quantity)),
    new Decimal(0)
  );
  if (orderDiscount.isNegative() || orderDiscount.gt(grossSubtotal)) {
    throw new Error("order.discountTooHigh");
  }
  let subtotal = new Decimal(0);
  let discount = new Decimal(0);
  let tax = new Decimal(0);
  let cgst = new Decimal(0);
  let sgst = new Decimal(0);
  let igst = new Decimal(0);

  const calculatedLines = lines.map((line) => {
    const lineSubtotal = round2(line.unitPrice.plus(line.addonTotal).times(line.quantity));
    const allocatedOrderDiscount = grossSubtotal.isZero()
      ? new Decimal(0)
      : orderDiscount.times(lineSubtotal).dividedBy(grossSubtotal);
    const requestedDiscount = round2(D(line.discount ?? 0).plus(allocatedOrderDiscount));
    const lineDiscount = requestedDiscount.gt(lineSubtotal) ? lineSubtotal : requestedDiscount;
    const taxable = lineSubtotal.minus(lineDiscount);
    const lineTax = calculateGst(taxable, line.taxRate, options.interState || line.interState);
    const lineTotal = taxable.plus(lineTax.total);

    subtotal = subtotal.plus(lineSubtotal);
    discount = discount.plus(lineDiscount);
    tax = tax.plus(lineTax.total);
    cgst = cgst.plus(lineTax.cgst);
    sgst = sgst.plus(lineTax.sgst);
    igst = igst.plus(lineTax.igst);

    return { subtotal: lineSubtotal, discount: lineDiscount, tax: lineTax, total: lineTotal };
  });

  const total = subtotal.minus(discount).plus(tax).plus(serviceCharge).plus(deliveryCharge);
  return {
    subtotal: round2(subtotal),
    discount: round2(discount),
    tax: round2(tax),
    cgst: round2(cgst),
    sgst: round2(sgst),
    igst: round2(igst),
    serviceCharge: round2(serviceCharge),
    deliveryCharge: round2(deliveryCharge),
    total: round2(total),
    lines: calculatedLines,
  };
}

/** JSON.stringify replacer for Decimal values returned by Nest controllers. */
export function decimalReplacer(_key: string, value: unknown): unknown {
  if (value && typeof value === "object") {
    const candidate = value as { toFixed?: unknown; toString?: unknown };
    if (typeof candidate.toFixed === "function" && typeof candidate.toString === "function") {
      return Number(String(candidate.toString()));
    }
  }
  return value;
}
