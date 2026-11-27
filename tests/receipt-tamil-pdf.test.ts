import { PDFDict, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { ReceiptPdfService } from "../src/nest/payments/receipt-pdf.service";
import type { ReceiptSource } from "../src/nest/payments/receipt-export.types";
import { resolveReceiptLabels } from "../src/nest/payments/receipt-labels";

async function loadCustomFontNames(bytes: Uint8Array): Promise<string[]> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const names: string[] = [];

  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    const dict = object instanceof PDFRawStream ? object.dict : object instanceof PDFDict ? object : undefined;
    if (!dict) continue;
    const subtype = dict.get(PDFName.of("Subtype"));
    if (subtype?.toString() !== "/CIDFontType2") continue;
    const baseFont = dict.get(PDFName.of("BaseFont"));
    if (baseFont) names.push(baseFont.toString());
  }

  return names;
}

function buildSource(language: "en" | "ta"): ReceiptSource {
  const tamil = language === "ta";
  return {
    invoiceNumber: "INV-0001",
    issuedAt: tamil ? "01 ஜன 2026, 10:00" : "01 Jan 2026, 10:00",
    seller: {
      name: tamil ? "தமிழ் உணவகம்" : "Spice House",
      addressLines: [tamil ? "சென்னை" : "Downtown"],
      gstin: "33ABCDE1234F1Z5",
    },
    buyer: { name: tamil ? "வாடிக்கையாளர்" : "Walk-in customer" },
    lines: [
      {
        name: tamil ? "இட்லி" : "Idli",
        quantity: 2,
        unitPrice: "20.00",
        discount: "0.00",
        taxableValue: "40.00",
        taxRate: "0%",
        total: "40.00",
      },
    ],
    totals: {
      subtotal: "40.00",
      discount: "0.00",
      taxableValue: "40.00",
      gst: { cgst: "0.00", sgst: "0.00", igst: "0.00" },
      taxTotal: "0.00",
      grandTotal: "40.00",
      paid: "40.00",
      balance: "0.00",
    },
    payment: { method: tamil ? "ரொக்கம்" : "CASH" },
    labels: resolveReceiptLabels(undefined, language),
  };
}

describe("ReceiptPdfService", () => {
  it("embeds a Tamil Unicode font when Tamil text is present", async () => {
    const bytes = await new ReceiptPdfService().render(buildSource("ta"), "a4");

    expect(bytes.length).toBeGreaterThan(10_000);

    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(pdf.getPageCount()).toBe(1);

    const fontNames = await loadCustomFontNames(bytes);
    expect(fontNames.length).toBeGreaterThan(0);
    expect(fontNames.some((name) => name.includes("NotoSansTamil"))).toBe(true);
  });

  it("renders an ASCII receipt with the built-in font", async () => {
    const bytes = await new ReceiptPdfService().render(buildSource("en"), "a4");

    expect(bytes.length).toBeLessThan(10_000);
    expect(await loadCustomFontNames(bytes)).toEqual([]);
  });
});
