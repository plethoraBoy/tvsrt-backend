import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  createOrderSchema,
  confirmPasswordResetSchema,
  loginSchema,
  meetsWCAG,
  recordPaymentSchema,
  refundSchema,
  requestPasswordResetSchema,
  taxRuleSchema
} from "../src/index.js";

const taxRule = {
  cgstRate: 2.5,
  sgstRate: 2.5,
  igstRate: 0,
  mode: "EXCLUSIVE" as const,
  interState: false
};

describe("shared validation schemas", () => {
  it("normalizes login email or username and rejects weak passwords", () => {
    expect(loginSchema.parse({ email: " Admin@POS.com ", password: "password123" })).toEqual({
      email: "admin@pos.com",
      password: "password123"
    });
    expect(loginSchema.parse({ identifier: " Cashier ", password: "password123" })).toEqual({
      identifier: "cashier",
      password: "password123"
    });
    expect(loginSchema.safeParse({ email: "bad", password: "x" }).success).toBe(false);
    expect(loginSchema.safeParse({ password: "password123" }).success).toBe(false);
  });

  it("validates the email OTP reset payloads", () => {
    expect(requestPasswordResetSchema.parse({ email: " Admin@POS.com " })).toEqual({
      email: "admin@pos.com"
    });
    expect(requestPasswordResetSchema.safeParse({ email: "bad" }).success).toBe(false);
    expect(
      confirmPasswordResetSchema.parse({ email: "admin@pos.com", otp: " 123456 ", newPassword: "password123" })
    ).toEqual({ email: "admin@pos.com", otp: "123456", newPassword: "password123" });
    expect(confirmPasswordResetSchema.safeParse({ email: "admin@pos.com", otp: "12a456", newPassword: "password123" }).success).toBe(false);
  });

  it("requires a uuid idempotency key for orders and payments", () => {
    const key = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
    const result = createOrderSchema.safeParse({
      branchId: "branch-1",
      type: "DINE_IN",
      idempotencyKey: key,
      items: [
        {
          menuItemId: "item-1",
          addonIds: [],
          quantity: 1,
          unitPriceMinor: 19900,
          addonTotalMinor: 0,
          taxRule
        }
      ]
    });
    expect(result.success).toBe(true);
    expect(recordPaymentSchema.safeParse({ orderId: "o1", method: "CASH", amountMinor: 100, idempotencyKey: key }).success).toBe(true);
    expect(recordPaymentSchema.safeParse({ orderId: "o1", method: "CASH", amountMinor: 100, idempotencyKey: "nope" }).success).toBe(false);
  });

  it("requires explicit refund permission", () => {
    expect(refundSchema.safeParse({ orderId: "o1", amountMinor: 100, reason: "Duplicate charge", permission: "payments.refund" }).success).toBe(true);
    expect(refundSchema.safeParse({ orderId: "o1", amountMinor: 100, reason: "Duplicate charge", permission: "orders.read" }).success).toBe(false);
  });

  it("rejects impossible tax rates", () => {
    expect(taxRuleSchema.safeParse({ ...taxRule, cgstRate: 101 }).success).toBe(false);
  });
});

describe("WCAG contrast validation", () => {
  it("computes contrast ratio for white on black", () => {
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 1);
  });

  it("computes contrast ratio for black on white", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
  });

  it("returns null for invalid hex colors", () => {
    expect(contrastRatio("not-a-color", "#ffffff")).toBeNull();
    expect(contrastRatio("#ffffff", "bad")).toBeNull();
  });

  it("evaluates AA normal text threshold", () => {
    expect(meetsWCAG(4.5, "AA")).toBe(true);
    expect(meetsWCAG(4.4, "AA")).toBe(false);
    expect(meetsWCAG(7, "AAA")).toBe(true);
    expect(meetsWCAG(3, "AA", true)).toBe(true);
    expect(meetsWCAG(2.9, "AA", true)).toBe(false);
  });
});
