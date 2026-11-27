import { describe, expect, it } from "vitest";
import { buildThermalReceipt, textLength } from "../src/index";
import { createSource, labels } from "./fixtures";

describe("buildThermalReceipt", () => {
  it("uses 32 columns for 58mm and 48 columns for 80mm", () => {
    expect(buildThermalReceipt(createSource(), "58mm").columns).toBe(32);
    expect(buildThermalReceipt(createSource(), "80mm").columns).toBe(48);
  });

  it("wraps long item names so printable rows never exceed the paper width", () => {
    const receipt = buildThermalReceipt(
      createSource({ itemName: "A very long filter coffee with extra details and a long suffix" }),
      "58mm"
    );

    expect(receipt.lines.length).toBeGreaterThan(10);
    expect(receipt.lines.every((line) => textLength(line) <= receipt.columns)).toBe(true);
    expect(receipt.text).toContain("INR 21.00");
  });

  it("returns an ESC-POS-ready payload and the Tamil Unicode note when needed", () => {
    const receipt = buildThermalReceipt(createSource({ itemName: "காபி" }), "80mm");

    expect(receipt.payload.startsWith("\u001b@")).toBe(true);
    expect(receipt.payload.endsWith("\u001bd\u0003")).toBe(true);
    expect(receipt.tamil.tamilFontRequired).toBe(true);
    expect(receipt.text.replace(/\n/gu, " ")).toContain(labels.tamilUnicodeNote);
  });
});
