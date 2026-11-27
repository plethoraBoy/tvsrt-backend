import { describe, expect, it } from "vitest";
import { formatKitchenTicketText, formatReceiptText } from "../src/escpos";
import { DEFAULT_TAMIL_CAPABILITY } from "../src/types";
import type { KitchenTicketRequest, ReceiptRequest } from "../src/types";

const RECEIPT: ReceiptRequest = {
  orderNumber: "A-42",
  width: "58mm",
  lines: [{ label: "Masala Dosa", quantity: 2, amountMinor: 24000 }],
  subtotalMinor: 24000,
  taxMinor: 4320,
  totalMinor: 28320,
};

const KITCHEN: KitchenTicketRequest = {
  orderNumber: "A-42",
  width: "80mm",
  station: "HOT",
  items: [{ label: "Masala Dosa", quantity: 2 }],
};

describe("locale-aware hardware labels", () => {
  it("uses English receipt labels by default", () => {
    const text = formatReceiptText(RECEIPT);
    expect(text).toContain("Sky View");
    expect(text).toContain("Order #A-42");
    expect(text).toContain("Subtotal");
    expect(text).toContain("Tax");
    expect(text).toContain("Total");
  });

  it("uses Tamil receipt labels from the request locale while keeping business data", () => {
    const text = formatReceiptText({ ...RECEIPT, locale: "ta-IN" });
    expect(text).toContain("Sky View");
    expect(text).toContain("ஆர்டர் #A-42");
    expect(text).toContain("இடைத்தொகை");
    expect(text).toContain("வரி");
    expect(text).toContain("மொத்தம்");
    expect(text).toContain("2x Masala Dosa");
    expect(text).toContain("₹283.20");
  });

  it("uses Tamil kitchen labels from the request locale", () => {
    const english = formatKitchenTicketText(KITCHEN);
    expect(english).toContain("KITCHEN TICKET");
    expect(english).toContain("Station: HOT");

    const tamil = formatKitchenTicketText({ ...KITCHEN, locale: "ta" });
    expect(tamil).toContain("சமையலறை டிக்கெட்");
    expect(tamil).toContain("நிலையம்: HOT");
    expect(tamil).toContain("2x Masala Dosa");
  });

  it("exposes the localized Tamil font caveat", () => {
    expect(DEFAULT_TAMIL_CAPABILITY.note).toContain("Tamil Unicode");
    expect(DEFAULT_TAMIL_CAPABILITY.embeddedFont).toBe(false);
  });
});
