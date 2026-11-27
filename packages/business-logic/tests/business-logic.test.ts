import { describe, expect, it } from "vitest";
import {
  allocateByWeights,
  applyInventoryMovement,
  calculateConsumption,
  calculateOrderTotals,
  calculateTax,
  createOfflineOperation,
  decimalToMinor,
  formatMoneyMinor,
  minorToDecimal,
  resolveSyncConflict
} from "../src/index";
import type { TaxRule } from "@restaurant-pos/types";

const exclusive: TaxRule = {
  cgstRate: 2.5,
  sgstRate: 2.5,
  igstRate: 0,
  mode: "EXCLUSIVE",
  interState: false
};

const inclusive: TaxRule = { ...exclusive, mode: "INCLUSIVE" };
const interState: TaxRule = { cgstRate: 0, sgstRate: 0, igstRate: 5, mode: "EXCLUSIVE", interState: true };

describe("money", () => {
  it("converts decimal strings to integer paise without float drift", () => {
    expect(decimalToMinor("199.99")).toBe(19999);
    expect(decimalToMinor("0.05")).toBe(5);
    expect(decimalToMinor(19.99)).toBe(1999);
    expect(minorToDecimal(19999)).toBe("199.99");
    expect(formatMoneyMinor(19999)).toContain("199.99");
  });

  it("allocates rounded integer components that sum to the original value", () => {
    expect(allocateByWeights(101, [1, 1, 1])).toEqual([34, 34, 33]);
    expect(allocateByWeights(500, [2.5, 2.5])).toEqual([250, 250]);
  });
});

describe("GST calculation", () => {
  it("splits exclusive CGST and SGST equally", () => {
    expect(calculateTax(10000, exclusive)).toEqual({
      taxableMinor: 10000,
      cgstMinor: 250,
      sgstMinor: 250,
      igstMinor: 0,
      totalTaxMinor: 500
    });
  });

  it("extracts tax from inclusive prices", () => {
    expect(calculateTax(10500, inclusive)).toEqual({
      taxableMinor: 10000,
      cgstMinor: 250,
      sgstMinor: 250,
      igstMinor: 0,
      totalTaxMinor: 500
    });
  });

  it("uses IGST for inter-state orders", () => {
    expect(calculateTax(10000, interState)).toEqual({
      taxableMinor: 10000,
      cgstMinor: 0,
      sgstMinor: 0,
      igstMinor: 500,
      totalTaxMinor: 500
    });
  });
});

describe("order totals", () => {
  it("applies line discounts, order discounts, and tax with consistent totals", () => {
    const totals = calculateOrderTotals({
      lines: [
        {
          menuItemId: "item-1",
          addonIds: [],
          quantity: 2,
          unitPriceMinor: 10000,
          addonTotalMinor: 500,
          taxRule: exclusive
        },
        {
          menuItemId: "item-2",
          addonIds: [],
          quantity: 1,
          unitPriceMinor: 5000,
          addonTotalMinor: 0,
          taxRule: exclusive
        }
      ],
      orderDiscountMinor: 1000,
      serviceChargeMinor: 2000,
      deliveryChargeMinor: 3000
    });

    const lineTotalSum = totals.lines.reduce((sum, line) => sum + line.line.lineTotalMinor, 0);
    expect(totals.subtotalMinor).toBe(25500);
    expect(totals.discountMinor).toBe(1000);
    expect(totals.cgstMinor + totals.sgstMinor + totals.igstMinor).toBe(totals.taxMinor);
    expect(totals.totalMinor).toBe(lineTotalSum + totals.serviceChargeMinor + totals.deliveryChargeMinor);
  });

  it("does not double-count tax for inclusive prices", () => {
    const totals = calculateOrderTotals({
      lines: [
        {
          menuItemId: "item-1",
          addonIds: [],
          quantity: 1,
          unitPriceMinor: 10500,
          addonTotalMinor: 0,
          taxRule: inclusive
        }
      ]
    });
    expect(totals.totalMinor).toBe(10500);
    expect(totals.taxMinor).toBe(500);
    expect(totals.taxableMinor).toBe(10000);
  });
});

describe("inventory", () => {
  const recipes = [
    {
      id: "recipe-1",
      menuItemId: "item-1",
      items: [
        { ingredientId: "rice", quantity: 100, unit: "g" },
        { ingredientId: "curry", quantity: 50, unit: "ml" }
      ]
    }
  ];

  it("deducts and restores recipe consumption symmetrically", () => {
    const consumption = calculateConsumption([
      { menuItemId: "item-1", quantity: 2, recipes },
      { menuItemId: "item-1", quantity: 1, recipes }
    ]);
    expect(consumption).toEqual([
      { ingredientId: "rice", quantity: 300, unit: "g" },
      { ingredientId: "curry", quantity: 150, unit: "ml" }
    ]);

    const initial = [
      { ingredientId: "rice", quantity: 5000, unit: "g" },
      { ingredientId: "curry", quantity: 3000, unit: "ml" }
    ];
    const deducted = applyInventoryMovement(initial, consumption, "DEDUCT");
    expect(deducted[0]?.quantity).toBe(4700);
    expect(applyInventoryMovement(deducted, consumption, "RESTORE")).toEqual(initial);
  });
});

describe("offline operations", () => {
  it("creates stable operation and idempotency identifiers", () => {
    let counter = 0;
    const idFactory = () => `id-${++counter}`;
    const operation = createOfflineOperation({ type: "CREATE_ORDER", payload: { order: 1 } }, idFactory);
    expect(operation.id).toBe("id-1");
    expect(operation.idempotencyKey).toBe("id-2");
    expect(operation.status).toBe("PENDING");
    expect(operation.attempts).toBe(0);
  });

  it("uses explicit conflict resolution rules", () => {
    const base = { id: "order-1", updatedAt: "2026-01-01T00:00:00.000Z", version: 1 };
    expect(resolveSyncConflict(base, { ...base, version: 2 }, "SERVER_WINS").action).toBe("USE_REMOTE");
    expect(resolveSyncConflict(base, { ...base, version: 2 }, "LOCAL_WINS").action).toBe("USE_LOCAL");
    expect(resolveSyncConflict(base, { ...base, version: 1 }, "MANUAL").action).toBe("MANUAL");
  });
});
