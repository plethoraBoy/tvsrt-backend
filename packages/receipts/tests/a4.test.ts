import { describe, expect, it } from "vitest";
import { buildA4InvoiceModel, renderA4Html } from "../src/index";
import { createSource, labels } from "./fixtures";

describe("buildA4InvoiceModel", () => {
  it("exposes caller-supplied GST amounts without recalculating tax", () => {
    const model = buildA4InvoiceModel(createSource());

    expect(model.format).toBe("a4");
    expect(model.invoiceNumber).toBe("INV-1001");
    expect(model.gstBreakdown.map((row) => row.value)).toEqual(["INR 0.50", "INR 0.50", "INR 0.00", "INR 1.00"]);
    expect(model.columns.map((column) => column.label)).toContain(labels.hsnSac);
    expect(model.tamil.tamilFontRequired).toBe(false);
  });

  it("flags Tamil content and adds the Unicode note to HTML", () => {
    const model = buildA4InvoiceModel(createSource({ itemName: "காபி" }));
    const html = renderA4Html(model);

    expect(model.tamil.tamilFontRequired).toBe(true);
    expect(model.tamil.embeddedPdfFontSupport).toBe(false);
    expect(model.footer.notes).toContain(labels.tamilUnicodeNote);
    expect(html).toContain("காபி");
    expect(html).toContain("Tamil");
  });
});
