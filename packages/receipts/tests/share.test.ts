import { describe, expect, it } from "vitest";
import { buildWhatsAppShareUrl } from "../src/index";
import { labels } from "./fixtures";

describe("buildWhatsAppShareUrl", () => {
  it("encodes the localized message and placeholders", () => {
    const url = buildWhatsAppShareUrl({
      invoiceNumber: "INV 1001",
      total: "21.00",
      sellerName: "Annan Cafe",
      issuedAt: "2026-11-21",
      labels,
    });

    expect(url.startsWith("https://wa.me/?text=")).toBe(true);
    expect(url).toContain(encodeURIComponent("Invoice INV 1001 from Annan Cafe for INR 21.00"));
    expect(url).not.toContain(" ");
  });

  it("normalizes a phone number when supplied", () => {
    const url = buildWhatsAppShareUrl({
      invoiceNumber: "INV-1001",
      total: "21.00",
      sellerName: "Annan Cafe",
      phoneNumber: "+91 98765-43210",
      labels,
    });

    expect(url.startsWith("https://wa.me/919876543210?text=")).toBe(true);
  });
});
