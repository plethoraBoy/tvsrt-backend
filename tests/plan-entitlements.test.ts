import { describe, expect, it } from "vitest";
import { resolveFeatureEntitlement } from "../src/nest/common/plan-entitlements";

describe("plan entitlements", () => {
  it("allows features included in the active plan", () => {
    const result = resolveFeatureEntitlement("pos.sell", [
      { featureKey: "pos.sell", limitValue: null },
    ]);
    expect(result.allowed).toBe(true);
  });

  it("denies unknown features", () => {
    expect(resolveFeatureEntitlement("marketing.crm", []).allowed).toBe(false);
  });

  it("lets explicit tenant DENY override plan features", () => {
    const result = resolveFeatureEntitlement(
      "reports.view",
      [{ featureKey: "reports.view", limitValue: null }],
      [{ featureKey: "reports.view", effect: "DENY", limitValue: null }],
    );
    expect(result.allowed).toBe(false);
  });

  it("applies tenant ALLOW limits", () => {
    const result = resolveFeatureEntitlement(
      "whatsapp.messages",
      [],
      [{ featureKey: "whatsapp.messages", effect: "ALLOW", limitValue: 4000 }],
    );
    expect(result).toEqual({ allowed: true, limitValue: 4000 });
  });
});
