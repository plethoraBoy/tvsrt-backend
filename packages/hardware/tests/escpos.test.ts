import { describe, expect, it } from "vitest";
import {
  ESC,
  EscPosBuilder,
  RECEIPT_COLUMNS,
  buildReceiptCommand,
  bytesToHex,
  decodeBytes,
  drawerPulseBytes,
  formatReceiptText,
} from "../src/escpos";
import type { ReceiptRequest } from "../src/types";

const RECEIPT: ReceiptRequest = {
  orderNumber: "A-42",
  width: "58mm",
  lines: [{ label: "Masala Dosa", quantity: 2, amountMinor: 24000 }],
  subtotalMinor: 24000,
  taxMinor: 4320,
  totalMinor: 28320,
};

describe("ESC/POS builder", () => {
  it("emits deterministic init/align/bold/drawer/feed/cut bytes", () => {
    const bytes = new EscPosBuilder("58mm")
      .align("center")
      .bold(true)
      .openDrawer(100)
      .feed(2)
      .cut()
      .build();
    expect(bytesToHex(bytes)).toBe("1b401b61011b45011b700019191b64021d560100");
  });

  it("expresses drawer pulses in 2ms units", () => {
    expect([...drawerPulseBytes(100)]).toEqual([ESC, 0x70, 0, 25, 25]);
    expect([...drawerPulseBytes(40)]).toEqual([ESC, 0x70, 0, 10, 10]);
  });

  it("lays out 58mm and 80mm receipts within their column counts", () => {
    const narrow = formatReceiptText(RECEIPT);
    expect(RECEIPT_COLUMNS["58mm"]).toBe(32);
    expect(RECEIPT_COLUMNS["80mm"]).toBe(48);
    expect(narrow.trimEnd().split("\n").every((row) => Array.from(row).length <= 32)).toBe(true);
    expect(narrow).toContain("2x Masala Dosa");
    expect(narrow).toContain("₹283.20");

    const wide = formatReceiptText({ ...RECEIPT, width: "80mm" });
    expect(wide.trimEnd().split("\n").every((row) => Array.from(row).length <= 48)).toBe(true);
  });

  it("always exposes Tamil fallback metadata and never claims font embedding", () => {
    const document = buildReceiptCommand({ ...RECEIPT, width: "80mm", footer: "நன்றி" });
    expect(document.bytes[0]).toBe(ESC);
    expect(document.columns).toBe(48);
    expect(document.tamilFallback.embeddedFont).toBe(false);
    expect(document.tamilFallback.requiresExternalFont).toBe(true);
    expect(document.tamilFallback.fallback).toBe("external-font-required");
    expect(document.tamilFallback.containsTamil).toBe(true);
    expect(decodeBytes(document.bytes)).toContain("நன்றி");
    expect(buildReceiptCommand(RECEIPT).tamilFallback.containsTamil).toBe(false);
  });

  it("uses an injected transliterator and records what it changed", () => {
    const document = buildReceiptCommand({
      ...RECEIPT,
      width: "80mm",
      footer: "நன்றி",
      transliterateTamil: (value) => value.replace(/[\u0B80-\u0BFF]/gu, "?"),
    });
    expect(document.tamilFallback.fallback).toBe("caller-transliteration");
    expect(document.tamilFallback.requiresExternalFont).toBe(false);
    expect(document.tamilFallback.appliedTo).toContain("footer");
    expect(decodeBytes(document.bytes)).not.toContain("நன்றி");
    expect(decodeBytes(document.bytes)).toContain("???");
  });

  it("keeps UTF-8 Tamil when a caller fallback throws", () => {
    const document = buildReceiptCommand({
      ...RECEIPT,
      footer: "நன்றி",
      transliterateTamil: () => {
        throw new Error("bad transliterator");
      },
    });
    expect(document.tamilFallback.fallback).toBe("external-font-required");
    expect(decodeBytes(document.bytes)).toContain("நன்றி");
  });
});
