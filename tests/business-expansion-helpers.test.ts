import { describe, expect, it } from "vitest";
import { APPROVAL_DECIDE_PERMISSION } from "../src/nest/automation/automation.schemas.js";
import {
  ADMIN_ONLY_PERMISSIONS,
  hasPermission,
  PERMISSIONS,
  PERMISSION_ALIASES,
  ROLE_PERMISSIONS,
} from "../src/nest/common/permissions.js";
import { parseJsonValue, serializeJsonValue } from "../src/nest/common/json-value.js";
import {
  estimatedRecipeCost,
  parseRecipeInput,
  parseRecipeUpdate,
} from "../src/nest/recipes/recipe-values.js";
import { parseLoyaltyConfigPatch } from "../src/nest/loyalty/loyalty-values.js";
import {
  parseWasteBody,
  parseWasteQuery,
  wastageCost,
  wasteUnitCost,
} from "../src/nest/waste/waste-values.js";
import { buildReorderAlerts, suggestedOrderQty } from "../src/nest/inventory/reorder-alerts.js";
import {
  canReadAllDrafts,
  parseDraftPayload,
  serializeDraftPayload,
} from "../src/nest/pos-drafts/draft-values.js";
import { parseStationCreate, parseStationUpdate } from "../src/nest/kitchen-stations/station-values.js";
import {
  customerLifetimeValue,
  retentionByMonth,
  wastageAnalytics,
} from "../src/nest/reports/analytics-values.js";
import * as shared from "../../restaurant-pos/packages/shared/src/permissions.js";

describe("expanded permission vocabulary", () => {
  it("keeps the shared and backend copies in sync", () => {
    // Phase 2 froze approvals.manage, automation.* and integrations.* in both
    // graphs; settings.manage implies each of them in both copies as well.
    const backendValues = Object.values(PERMISSIONS).flatMap((group) => Object.values(group));
    const sharedValues = Object.values(shared.PERMISSIONS).flatMap((group) => Object.values(group));
    expect([...backendValues].sort()).toEqual([...sharedValues].sort());
    expect(ADMIN_ONLY_PERMISSIONS).toEqual(shared.ADMIN_ONLY_PERMISSIONS);

    for (const role of Object.keys(shared.ROLE_PERMISSIONS)) {
      expect(ROLE_PERMISSIONS[role]).toEqual(shared.ROLE_PERMISSIONS[role]);
    }

    expect(APPROVAL_DECIDE_PERMISSION).toBe("approvals.manage");
    expect(PERMISSION_ALIASES[PERMISSIONS.settings.manage]).toEqual(
      expect.arrayContaining([
        APPROVAL_DECIDE_PERMISSION,
        PERMISSIONS.automation.view,
        PERMISSIONS.automation.manage,
        PERMISSIONS.integrations.view,
        PERMISSIONS.integrations.manage,
      ])
    );
  });

  it("catalogues every new key and makes audit.view admin-only", () => {
    expect(ADMIN_ONLY_PERMISSIONS.has("audit.view")).toBe(true);
    expect(Object.values(PERMISSIONS).flatMap((group) => Object.values(group))).toEqual(
      expect.arrayContaining([
        "reservations.view",
        "reservations.create",
        "reservations.update",
        "reservations.delete",
        "recipes.view",
        "recipes.manage",
        "loyalty.view",
        "loyalty.configure",
        "waste.view",
        "waste.create",
        "stations.view",
        "stations.manage",
        "drafts.sync",
        APPROVAL_DECIDE_PERMISSION,
      ])
    );
  });

  it("grants new keys to the intended roles", () => {
    expect(ROLE_PERMISSIONS.WAITER).toEqual(expect.arrayContaining(["reservations.view", "reservations.create"]));
    expect(ROLE_PERMISSIONS.KITCHEN_STAFF).toContain("stations.view");
    expect(ROLE_PERMISSIONS.INVENTORY_MANAGER).toEqual(
      expect.arrayContaining(["recipes.view", "recipes.manage", "waste.view", "waste.create"])
    );
    expect(ROLE_PERMISSIONS.ACCOUNTANT).toEqual(expect.arrayContaining(["audit.view", "loyalty.view"]));
    expect(ROLE_PERMISSIONS.RESTAURANT_OWNER).toEqual(
      expect.arrayContaining(["recipes.manage", "drafts.sync", APPROVAL_DECIDE_PERMISSION])
    );
    expect(ROLE_PERMISSIONS.BRANCH_MANAGER).toEqual(
      expect.arrayContaining(["waste.create", "stations.manage", APPROVAL_DECIDE_PERMISSION])
    );
    expect(ROLE_PERMISSIONS.CASHIER).not.toContain(APPROVAL_DECIDE_PERMISSION);
  });

  it("treats manage/configure grants as satisfying read grants", () => {
    expect(hasPermission(["recipes.manage"], PERMISSIONS.recipes.view)).toBe(true);
    expect(hasPermission(["stations.manage"], PERMISSIONS.stations.view)).toBe(true);
    expect(hasPermission(["loyalty.configure"], PERMISSIONS.loyalty.view)).toBe(true);
    expect(hasPermission(["settings.manage"], PERMISSIONS.settings.view)).toBe(true);
    expect(hasPermission([PERMISSIONS.settings.manage], APPROVAL_DECIDE_PERMISSION)).toBe(true);
    expect(hasPermission([PERMISSIONS.settings.view], APPROVAL_DECIDE_PERMISSION)).toBe(false);
  });
});

describe("recipe values", () => {
  it("computes estimated cost from ingredient cost per unit", () => {
    const recipe = parseRecipeInput({
      menuItemId: "item-1",
      name: " Test Recipe ",
      items: [
        { ingredientId: "ing-1", quantity: "0.5", unit: "kg" },
        { ingredientId: "ing-2", quantity: 2, unit: "kg" },
      ],
    });
    expect(recipe.name).toBe("Test Recipe");
    expect(
      estimatedRecipeCost(
        recipe.items.map((item) => ({
          quantity: item.quantity,
          ingredient: { costPerUnit: item.ingredientId === "ing-1" ? 200 : 60 },
        }))
      )
    ).toBe("220.00");
  });

  it("rejects malformed recipe payloads", () => {
    expect(() => parseRecipeInput({ menuItemId: "", items: [] })).toThrow();
    expect(() =>
      parseRecipeUpdate({ items: [{ ingredientId: "ing-1", quantity: 0, unit: "kg" }] })
    ).toThrow();
  });
});

describe("JSON-backed values", () => {
  it("round-trips JSON values and tolerates legacy bare strings", () => {
    expect(parseJsonValue(serializeJsonValue({ enabled: true, count: 2 }))).toEqual({ enabled: true, count: 2 });
    expect(parseJsonValue(serializeJsonValue("INR"))).toBe("INR");
    expect(parseJsonValue("INR")).toBe("INR");
    expect(serializeJsonValue(undefined)).toBe("null");
  });
});

describe("loyalty config values", () => {
  it("accepts partial patches with decimal strings and integers", () => {
    expect(parseLoyaltyConfigPatch({ earnRate: "0.05", minRedeemPoints: "50" })).toEqual({
      earnRate: "0.05",
      minRedeemPoints: 50,
    });
  });

  it("rejects invalid expiry and negative rates", () => {
    expect(() => parseLoyaltyConfigPatch({ expiryDays: 0 })).toThrow();
    expect(() => parseLoyaltyConfigPatch({ earnRate: -1 })).toThrow();
  });
});

describe("waste values", () => {
  it("parses a waste payload and computes cost with batch precedence", () => {
    const input = parseWasteBody({
      branchId: "branch-1",
      ingredientId: "ing-1",
      batchId: "batch-1",
      quantity: "2.5",
      reason: " spoiled ",
    });
    expect(input).toEqual({
      branchId: "branch-1",
      ingredientId: "ing-1",
      batchId: "batch-1",
      quantity: "2.5",
      reason: "spoiled",
    });
    expect(wasteUnitCost("12.5", 10)).toBe("12.5");
    expect(wasteUnitCost(null, 10)).toBe("10");
    expect(wastageCost("2.5", "12.5")).toBe("31.25");
  });

  it("clamps query take and rejects reversed date ranges", () => {
    expect(parseWasteQuery({ take: "9999" }).take).toBe(500);
    expect(() => parseWasteQuery({ from: "2026-02-01", to: "2026-01-01" })).toThrow();
  });

  it("rejects out-of-range and impossible date filters before Prisma sees them", () => {
    expect(() => parseWasteQuery({ from: "13213-02-23" })).toThrow();
    expect(() => parseWasteQuery({ from: "275760-02-23" })).toThrow();
    expect(() => parseWasteQuery({ from: "2026-02-30" })).toThrow();
    expect(parseWasteQuery({ from: "2026-02-23" }).from?.getUTCFullYear()).toBe(2026);
  });
});

describe("reorder helpers", () => {
  it("only alerts at or below the reorder point and suggests topping up to the larger target", () => {
    const alerts = buildReorderAlerts([
      {
        branchId: "b1",
        ingredientId: "i1",
        name: "Low stock",
        current: "5",
        reorderPoint: "10",
        minStock: "12",
        leadTimeDays: 2,
      },
      {
        branchId: "b1",
        ingredientId: "i2",
        name: "Healthy stock",
        current: "20",
        reorderPoint: "10",
        leadTimeDays: 0,
      },
    ]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ ingredientId: "i1", leadTimeDays: 2, suggestedOrderQty: 7 });
    expect(suggestedOrderQty(10, 10, 0)).toBe(0);
  });
});

describe("draft and station values", () => {
  it("scopes drafts by role and round-trips payloads", () => {
    expect(canReadAllDrafts("Super Admin")).toBe(true);
    expect(canReadAllDrafts("RESTAURANT_OWNER")).toBe(true);
    expect(canReadAllDrafts("Cashier")).toBe(false);
    const payload = { cart: [{ id: "item-1", quantity: 2 }] };
    expect(parseDraftPayload(serializeDraftPayload(payload))).toEqual(payload);
    expect(parseDraftPayload('{"ready":true}')).toEqual({ ready: true });
  });

  it("validates station create and update payloads", () => {
    expect(parseStationCreate({ name: " Grill ", code: " GRILL ", sortOrder: 2 })).toEqual({
      name: "Grill",
      code: "GRILL",
      sortOrder: 2,
    });
    expect(parseStationUpdate({ active: false })).toEqual({ active: false });
    expect(() => parseStationUpdate({ sortOrder: 1.5 })).toThrow();
    expect(() => parseStationCreate({ name: "", code: "X" })).toThrow();
  });
});

describe("analytics helpers", () => {
  const orders = [
    {
      customerId: "c1",
      createdAt: new Date("2026-01-05T10:00:00Z"),
      customer: { name: "Ann" },
      payments: [{ amount: "100", status: "SUCCESS" }],
    },
    {
      customerId: "c1",
      createdAt: new Date("2026-02-05T10:00:00Z"),
      customer: { name: "Ann" },
      payments: [{ amount: "50", status: "SUCCESS" }],
    },
    {
      customerId: "c2",
      createdAt: new Date("2026-02-06T10:00:00Z"),
      customer: { name: "Bob" },
      payments: [{ amount: "30", status: "SUCCESS" }],
    },
  ];

  it("computes customer lifetime value and monthly retention", () => {
    const clv = customerLifetimeValue(orders);
    expect(clv.find((row) => row.customerId === "c1")).toMatchObject({
      name: "Ann",
      orders: 2,
      spent: 150,
      repeatRate: 0.5,
    });
    const retention = retentionByMonth(orders);
    expect(retention).toEqual([
      { month: "2026-01", returning: 0, total: 1, rate: 0 },
      { month: "2026-02", returning: 1, total: 2, rate: 0.5 },
    ]);
  });

  it("maps wastage records with derived cost", () => {
    expect(
      wastageAnalytics([
        {
          ingredientId: "ing-1",
          quantity: "2",
          unitCost: "12.5",
          reason: "spoiled",
          createdAt: new Date("2026-02-05T10:00:00Z"),
          ingredient: { name: "Chicken" },
        },
      ])
    ).toEqual([
      {
        ingredientId: "ing-1",
        name: "Chicken",
        quantity: 2,
        cost: 25,
        reason: "spoiled",
        createdAt: "2026-02-05T10:00:00.000Z",
      },
    ]);
  });
});
