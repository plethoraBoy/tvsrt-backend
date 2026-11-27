import type { TaxRule } from "@restaurant-pos/types";

/** A variant as it appears on a menu item (minor units). */
export interface PosVariantView {
  id: string;
  name: string;
  priceDeltaMinor: number;
  available: boolean;
}

/** A selectable add-on, flattened from its group for easy rendering. */
export interface PosAddonView {
  id: string;
  groupId: string;
  groupName: string;
  name: string;
  priceMinor: number;
  available: boolean;
  required: boolean;
  minSelect: number;
  maxSelect: number;
}

export interface PosAddonGroupView {
  id: string;
  name: string;
  required: boolean;
  minSelect: number;
  maxSelect: number;
  addons: PosAddonView[];
}

/** Canonical menu item used by every POS client. All money is in minor units. */
export interface PosMenuItemView {
  id: string;
  categoryId: string;
  name: string;
  nameTa?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  priceMinor: number;
  isVeg: boolean;
  isBestseller: boolean;
  available: boolean;
  taxRate: number;
  station?: string;
  taxRule: TaxRule;
  variants: PosVariantView[];
  addonGroups: PosAddonGroupView[];
}

/** Loose record accepted from either the legacy web API or the shared API. */
export interface LooseMenuRecord {
  id: string;
  categoryId: string;
  name: string;
  nameTa?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  price?: number | string | null;
  priceMinor?: number | string | null;
  taxRate?: number | string | null;
  isVeg?: boolean | null;
  available?: boolean | null;
  isBestseller?: boolean | null;
  station?: string | null;
  variants?: Array<{
    id: string;
    name: string;
    priceDelta?: number | string | null;
    priceDeltaMinor?: number | string | null;
    available?: boolean | null;
  }> | null;
  addonGroups?: Array<{
    id?: string | null;
    name?: string | null;
    required?: boolean | null;
    minSelect?: number | string | null;
    maxSelect?: number | string | null;
    addons?: LooseAddonRecord[] | null;
    addonGroup?: {
      id?: string | null;
      name?: string | null;
      required?: boolean | null;
      minSelect?: number | string | null;
      maxSelect?: number | string | null;
      addons?: LooseAddonRecord[] | null;
    } | null;
  }> | null;
}

interface LooseAddonRecord {
  id: string;
  name: string;
  price?: number | string | null;
  priceMinor?: number | string | null;
  available?: boolean | null;
}

/** Convert a monetary API value to integer minor units. */
export function toMinor(value: number | string | null | undefined, alreadyMinor = false): number {
  const numeric = Number(value ?? 0);
  if (!Number.isFinite(numeric)) return 0;
  return alreadyMinor ? Math.round(numeric) : Math.round(numeric * 100);
}

/** Derive a tax rule for an item rate, preserving the configured default mode. */
export function taxRuleForRate(rate: number | string | null | undefined, fallback: TaxRule): TaxRule {
  const percentage = Math.max(0, Math.min(100, Number(rate ?? 0) || 0));
  if (Math.abs(percentage - fallback.igstRate) < 0.001 && Math.abs(percentage - fallback.cgstRate - fallback.sgstRate) < 0.001) {
    return fallback;
  }
  return {
    ...fallback,
    cgstRate: percentage / 2,
    sgstRate: percentage / 2,
    igstRate: percentage,
  };
}

/**
 * Normalize a menu record from any supported API shape into the canonical
 * minor-unit view model used by the POS clients.
 */
export function normalizeMenuItem(record: LooseMenuRecord, fallbackTaxRule: TaxRule): PosMenuItemView {
  const taxRate = Number(record.taxRate ?? 0) || 0;
  const variants: PosVariantView[] = (record.variants ?? []).map((variant) => ({
    id: variant.id,
    name: variant.name,
    priceDeltaMinor:
      variant.priceDeltaMinor !== undefined && variant.priceDeltaMinor !== null
        ? toMinor(variant.priceDeltaMinor, true)
        : toMinor(variant.priceDelta),
    available: variant.available !== false,
  }));

  const addonGroups: PosAddonGroupView[] = (record.addonGroups ?? []).map((group) => {
    const source = group.addonGroup ?? group;
    const groupId = source.id ?? group.id ?? source.name ?? "group";
    const groupName = source.name ?? group.name ?? "Add-ons";
    const required = source.required ?? group.required ?? false;
    const minSelect = Number(source.minSelect ?? group.minSelect ?? 0) || 0;
    const maxSelect = Number(source.maxSelect ?? group.maxSelect ?? 0) || 0;
    const addons: PosAddonView[] = (source.addons ?? group.addons ?? []).map((addon) => ({
      id: addon.id,
      groupId,
      groupName,
      name: addon.name,
      priceMinor:
        addon.priceMinor !== undefined && addon.priceMinor !== null
          ? toMinor(addon.priceMinor, true)
          : toMinor(addon.price),
      available: addon.available !== false,
      required,
      minSelect,
      maxSelect,
    }));
    return { id: groupId, name: groupName, required, minSelect, maxSelect, addons };
  });

  return {
    id: record.id,
    categoryId: record.categoryId,
    name: record.name,
    nameTa: record.nameTa ?? null,
    description: record.description ?? null,
    imageUrl: record.imageUrl ?? null,
    priceMinor:
      record.priceMinor !== undefined && record.priceMinor !== null
        ? toMinor(record.priceMinor, true)
        : toMinor(record.price),
    isVeg: record.isVeg !== false,
    isBestseller: record.isBestseller === true,
    available: record.available !== false,
    taxRate,
    station: record.station ?? undefined,
    taxRule: taxRuleForRate(taxRate, fallbackTaxRule),
    variants,
    addonGroups,
  };
}

/** Normalize a list, dropping malformed records. */
export function normalizeMenu(items: LooseMenuRecord[], fallbackTaxRule: TaxRule): PosMenuItemView[] {
  return items
    .filter((item) => Boolean(item?.id && item?.name))
    .map((item) => normalizeMenuItem(item, fallbackTaxRule));
}

/** All add-ons of a menu item, flattened for selection state. */
export function allAddons(item: PosMenuItemView): PosAddonView[] {
  return item.addonGroups.flatMap((group) => group.addons);
}

/** Localized item name helper shared by the clients. */
export function localizedItemName(item: Pick<PosMenuItemView, "name" | "nameTa">, locale: string): string {
  return locale.startsWith("ta") && item.nameTa ? item.nameTa : item.name;
}
