import { describe, expect, it } from "vitest";
import type { TaxRule } from "@restaurant-pos/types";
import {
  EMPTY_CHARGES,
  addLine,
  buildCartLine,
  buildOrderDraft,
  calculateCartTotals,
  cartLineKey,
  changeQuantity,
  formatMinor,
  normalizeMenuItem,
  parseRupeesToMinor,
  toBackendOrderBody,
  type LooseMenuRecord,
} from "../src/index.js";

const RULE: TaxRule = {
  cgstRate: 9,
  sgstRate: 9,
  igstRate: 18,
  mode: "EXCLUSIVE",
  interState: false,
};

const WEB_ITEM: LooseMenuRecord = {
  id: "item-1",
  categoryId: "cat-1",
  name: "Masala Dosa",
  price: 120.5,
  taxRate: 18,
  isVeg: true,
  available: true,
  variants: [{ id: "var-1", name: "Large", priceDelta: 10 }],
  addonGroups: [
    {
      addonGroup: {
        id: "group-1",
        name: "Extras",
        addons: [{ id: "addon-1", name: "Extra chutney", price: 5.5 }],
      },
    },
  ],
};

const MOBILE_ITEM: LooseMenuRecord = {
  id: "item-1",
  categoryId: "cat-1",
  name: "Masala Dosa",
  priceMinor: 12050,
  taxRate: 18,
  isVeg: true,
  available: true,
  variants: [{ id: "var-1", name: "Large", priceDeltaMinor: 1000 }],
  addonGroups: [
    {
      id: "group-1",
      name: "Extras",
      addons: [{ id: "addon-1", name: "Extra chutney", priceMinor: 550 }],
    },
  ],
};

describe("menu normalization", () => {
  it("normalizes legacy rupee records to minor units", () => {
    const item = normalizeMenuItem(WEB_ITEM, RULE);
    expect(item.priceMinor).toBe(12050);
    expect(item.variants[0]?.priceDeltaMinor).toBe(1000);
    expect(item.addonGroups[0]?.addons[0]?.priceMinor).toBe(550);
    expect(item.taxRule).toEqual(RULE);
  });

  it("normalizes minor-unit records without double conversion", () => {
    const item = normalizeMenuItem(MOBILE_ITEM, RULE);
    expect(item.priceMinor).toBe(12050);
    expect(item.variants[0]?.priceDeltaMinor).toBe(1000);
    expect(item.addonGroups[0]?.addons[0]?.priceMinor).toBe(550);
  });

  it("derives a split GST rule for a non-default rate", () => {
    const item = normalizeMenuItem({ ...WEB_ITEM, taxRate: 5 }, RULE);
    expect(item.taxRule.cgstRate).toBe(2.5);
    expect(item.taxRule.sgstRate).toBe(2.5);
    expect(item.taxRule.igstRate).toBe(5);
  });
});

describe("cart helpers", () => {
  const item = normalizeMenuItem(WEB_ITEM, RULE);

  it("builds a stable line key and merges repeated selections", () => {
    const first = buildCartLine(item, { variantId: "var-1", addonIds: ["addon-1"], quantity: 1 });
    const second = buildCartLine(item, { variantId: "var-1", addonIds: ["addon-1"], quantity: 2 });
    expect(first.key).toBe(cartLineKey("item-1", "var-1", ["addon-1"]));
    expect(addLine([first], second)[0]?.quantity).toBe(3);
    expect(changeQuantity([first], first.key, -1)).toEqual([]);
  });

  it("calculates line totals in integer paise", () => {
    const line = buildCartLine(item, { variantId: "var-1", addonIds: ["addon-1"], quantity: 2 });
    expect(line.unitPriceMinor).toBe(13050);
    expect(line.addonTotalMinor).toBe(550);
    expect((line.unitPriceMinor + line.addonTotalMinor) * line.quantity).toBe(27200);
  });

  it("uses shared GST totals including whole-order charges", () => {
    const line = buildCartLine(item, { addonIds: [], quantity: 1 });
    const totals = calculateCartTotals(
      [{ ...line, unitPriceMinor: 10000, addonTotalMinor: 0 }],
      { ...EMPTY_CHARGES, serviceChargeMinor: 5000, deliveryChargeMinor: 3000 },
    );
    expect(totals.subtotalMinor).toBe(10000);
    expect(totals.taxMinor).toBe(1800);
    expect(totals.totalMinor).toBe(19800);
  });
});

describe("order drafting", () => {
  const item = normalizeMenuItem(WEB_ITEM, RULE);
  const line = buildCartLine(item, { variantId: "var-1", addonIds: ["addon-1"], quantity: 2 });

  it("rejects an empty cart with a translation key", () => {
    const result = buildOrderDraft({ branchId: "branch-1", orderType: "DINE_IN", lines: [] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBe("validation.order.itemsRequired");
  });

  it("produces a validated payload, idempotency key and backend body", () => {
    const result = buildOrderDraft({
      branchId: "branch-1",
      orderType: "DINE_IN",
      tableId: "table-1",
      lines: [{ ...line, unitPriceMinor: 10000, addonTotalMinor: 0 }],
      notes: "No onion",
      charges: { ...EMPTY_CHARGES, orderDiscountMinor: 500 },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/i);
    expect(result.input.items[0]?.variantId).toBe("var-1");
    expect(result.input.orderDiscountMinor).toBe(500);
    expect(result.body.branchId).toBe("branch-1");
    expect(result.body.discount).toBe(5);
    expect(result.body.items[0]?.quantity).toBe(2);
    expect(result.totalMinor).toBe(23010);
  });

  it("maps selected add-ons into the legacy backend item shape", () => {
    const body = toBackendOrderBody({
      branchId: "b",
      type: "TAKEAWAY",
      items: [
        {
          menuItemId: "item-1",
          variantId: "var-1",
          addonIds: ["addon-1"],
          quantity: 2,
          unitPriceMinor: 12050,
          addonTotalMinor: 1100,
          taxRule: RULE,
        },
      ],
      clientLines: [line],
      idempotencyKey: "00000000-0000-4000-8000-000000000000",
    });
    expect(body.items[0]?.addons[0]).toEqual({ name: "Extra chutney", price: 5.5, quantity: 1 });
  });
});

describe("money formatting", () => {
  it("formats minor units and parses rupee input", () => {
    expect(formatMinor(123450, "en")).toContain("1,234.50");
    expect(parseRupeesToMinor("1,234.50")).toBe(123450);
    expect(parseRupeesToMinor("-5")).toBe(0);
  });
});
