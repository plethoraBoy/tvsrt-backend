import { describe, expect, it } from "vitest";
import { D, calculateGst, calculateOrderTotals, num, str, toMinor } from "../src/nest/common/money.js";

describe("exact money arithmetic", () => {
  it("splits intra-state GST evenly with HALF_UP rounding", () => {
    const gst = calculateGst("100", "5");
    expect(str(gst.cgst)).toBe("2.50");
    expect(str(gst.sgst)).toBe("2.50");
    expect(str(gst.total)).toBe("5.00");
  });

  it("uses IGST for inter-state supplies", () => {
    const gst = calculateGst("100", "18", true);
    expect(num(gst.cgst)).toBe(0);
    expect(num(gst.sgst)).toBe(0);
    expect(str(gst.igst)).toBe("18.00");
  });

  it("calculates line totals, service charges and GST components", () => {
    const totals = calculateOrderTotals(
      [{ unitPrice: D("100"), addonTotal: D(0), quantity: 2, taxRate: D("5") }],
      { serviceCharge: "10" }
    );
    expect(str(totals.subtotal)).toBe("200.00");
    expect(str(totals.cgst)).toBe("5.00");
    expect(str(totals.sgst)).toBe("5.00");
    expect(str(totals.serviceCharge)).toBe("10.00");
    expect(str(totals.total)).toBe("220.00");
  });

  it("allocates order discount proportionally across lines", () => {
    const totals = calculateOrderTotals(
      [
        { unitPrice: D("100"), addonTotal: D(0), quantity: 1, taxRate: D("5") },
        { unitPrice: D("200"), addonTotal: D(0), quantity: 1, taxRate: D("5") },
      ],
      { orderDiscount: "30" }
    );
    expect(str(totals.lines[0].discount)).toBe("10.00");
    expect(str(totals.lines[1].discount)).toBe("20.00");
    expect(str(totals.discount)).toBe("30.00");
    expect(str(totals.tax)).toBe("13.50");
    expect(str(totals.total)).toBe("283.50");
  });

  it("rejects an order discount larger than the gross subtotal", () => {
    expect(() =>
      calculateOrderTotals(
        [{ unitPrice: D("100"), addonTotal: D(0), quantity: 1, taxRate: D("5") }],
        { orderDiscount: "100.01" }
      )
    ).toThrow("order.discountTooHigh");
    expect(() =>
      calculateOrderTotals(
        [{ unitPrice: D("100"), addonTotal: D(0), quantity: 1, taxRate: D("5") }],
        { orderDiscount: "-1" }
      )
    ).toThrow("order.discountTooHigh");
  });

  it("converts to integer minor units", () => {
    expect(toMinor("123.456")).toBe(12346);
    expect(toMinor("0.005")).toBe(1);
  });
});
