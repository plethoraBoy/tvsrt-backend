import { calculateOrderTotals } from "@restaurant-pos/business-logic";
import type { OrderTotals, TaxRule } from "@restaurant-pos/types";
import { allAddons, type PosMenuItemView } from "./menu";

/** A single line in a POS cart. All money is stored as integer minor units. */
export interface PosCartLine {
  key: string;
  menuItemId: string;
  name: string;
  nameTa?: string | null;
  variantId?: string;
  variantName?: string | null;
  addonIds: string[];
  addonNames: string[];
  unitPriceMinor: number;
  addonTotalMinor: number;
  discountMinor?: number;
  quantity: number;
  taxRule: TaxRule;
  isVeg: boolean;
  notes?: string;
}

/** Charges that apply to the whole order rather than to a line. */
export interface PosCharges {
  orderDiscountMinor: number;
  serviceChargeMinor: number;
  serviceChargeTaxable: boolean;
  deliveryChargeMinor: number;
}

export const EMPTY_CHARGES: PosCharges = {
  orderDiscountMinor: 0,
  serviceChargeMinor: 0,
  serviceChargeTaxable: false,
  deliveryChargeMinor: 0,
};

export interface PosItemSelection {
  variantId?: string;
  addonIds: string[];
  quantity: number;
  notes?: string;
}

/** Stable identity for a line: item + variant + sorted add-ons. */
export function cartLineKey(menuItemId: string, variantId?: string, addonIds: string[] = []): string {
  return `${menuItemId}|${variantId ?? ""}|${[...addonIds].sort().join(",")}`;
}

/** Price of one unit including its selected add-ons. */
export function lineUnitMinor(line: PosCartLine): number {
  return line.unitPriceMinor + line.addonTotalMinor;
}

/** Gross price of the whole line before discounts and tax. */
export function lineTotalMinor(line: PosCartLine): number {
  return lineUnitMinor(line) * line.quantity;
}

/** Build a cart line from a menu item and the user's customization selection. */
export function buildCartLine(item: PosMenuItemView, selection: PosItemSelection): PosCartLine {
  const variant = item.variants.find((entry) => entry.id === selection.variantId);
  const selected = allAddons(item).filter((addon) => selection.addonIds.includes(addon.id));
  const addonIds = selected.map((addon) => addon.id).sort();

  return {
    key: cartLineKey(item.id, variant?.id, addonIds),
    menuItemId: item.id,
    name: item.name,
    nameTa: item.nameTa,
    variantId: variant?.id,
    variantName: variant?.name ?? null,
    addonIds,
    addonNames: selected.map((addon) => addon.name),
    unitPriceMinor: item.priceMinor + (variant?.priceDeltaMinor ?? 0),
    addonTotalMinor: selected.reduce((sum, addon) => sum + addon.priceMinor, 0),
    quantity: Math.max(1, Math.floor(selection.quantity) || 1),
    taxRule: item.taxRule,
    isVeg: item.isVeg,
    notes: selection.notes?.trim() || undefined,
  };
}

/** Add a line, merging quantities when the same selection already exists. */
export function addLine(lines: PosCartLine[], line: PosCartLine): PosCartLine[] {
  const existing = lines.find((entry) => entry.key === line.key);
  if (!existing) return [...lines, line];
  return lines.map((entry) =>
    entry.key === line.key ? { ...entry, quantity: entry.quantity + line.quantity } : entry,
  );
}

/** Adjust a line's quantity and drop lines that reach zero. */
export function changeQuantity(lines: PosCartLine[], key: string, delta: number): PosCartLine[] {
  return lines
    .map((entry) => (entry.key === key ? { ...entry, quantity: entry.quantity + delta } : entry))
    .filter((entry) => entry.quantity > 0);
}

export function removeLine(lines: PosCartLine[], key: string): PosCartLine[] {
  return lines.filter((entry) => entry.key !== key);
}

/** Authoritative-per-client totals using the shared GST-aware calculator. */
export function calculateCartTotals(
  lines: PosCartLine[],
  charges: PosCharges = EMPTY_CHARGES,
  serviceTaxRule?: TaxRule,
): OrderTotals {
  return calculateOrderTotals({
    lines: lines.map((line) => ({
      menuItemId: line.menuItemId,
      variantId: line.variantId,
      addonIds: line.addonIds,
      quantity: line.quantity,
      unitPriceMinor: line.unitPriceMinor,
      addonTotalMinor: line.addonTotalMinor,
      discountMinor: line.discountMinor,
      notes: line.notes,
      taxRule: line.taxRule,
    })),
    orderDiscountMinor: charges.orderDiscountMinor,
    serviceChargeMinor: charges.serviceChargeMinor,
    serviceChargeTaxable: charges.serviceChargeTaxable,
    deliveryChargeMinor: charges.deliveryChargeMinor,
    serviceTaxRule,
  });
}

/** Safe totals for rendering: returns null for an empty cart. */
export function tryCartTotals(
  lines: PosCartLine[],
  charges: PosCharges = EMPTY_CHARGES,
  serviceTaxRule?: TaxRule,
): OrderTotals | null {
  if (lines.length === 0) return null;
  try {
    return calculateCartTotals(lines, charges, serviceTaxRule);
  } catch {
    return null;
  }
}
