import { describe, expect, it } from "vitest";
import { PERMISSIONS, en, hasPermission, permissionsForRole, ta } from "../src/index";

function keyPaths(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) => keyPaths(child, prefix ? `${prefix}.${key}` : key));
}

describe("permissions", () => {
  it("supports wildcards and namespace wildcards", () => {
    expect(hasPermission(["*"], PERMISSIONS.payments.refund)).toBe(true);
    expect(hasPermission(["orders.*"], PERMISSIONS.orders.cancel)).toBe(true);
    expect(hasPermission(["orders.*"], PERMISSIONS.payments.refund)).toBe(false);
    expect(hasPermission(undefined, PERMISSIONS.orders.view)).toBe(false);
  });

  it("does not grant refund permission to cashiers", () => {
    expect(hasPermission(permissionsForRole("CASHIER"), PERMISSIONS.payments.refund)).toBe(false);
    expect(hasPermission(permissionsForRole("ACCOUNTANT"), PERMISSIONS.reports.export)).toBe(true);
  });
});

describe("locales", () => {
  it("keeps English and Tamil key structures aligned", () => {
    const englishKeys = keyPaths(en).sort();
    const tamilKeys = keyPaths(ta).sort();
    expect(tamilKeys).toEqual(englishKeys);
  });

  it("contains every navigation key in both languages", () => {
    for (const key of ["dashboard", "pos", "orders", "kitchen", "menu", "tables", "inventory", "customers", "staff", "reports", "settings"]) {
      expect(en.nav[key as keyof typeof en.nav]).toBeTruthy();
      expect(ta.nav[key as keyof typeof ta.nav]).toBeTruthy();
    }
  });
});
