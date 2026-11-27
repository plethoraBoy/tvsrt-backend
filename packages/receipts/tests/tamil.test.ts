import { describe, expect, it } from "vitest";
import { TAMIL_FALLBACK_CAPABILITIES, buildTamilFallback, containsTamil } from "../src/index";
import { labels } from "./fixtures";

describe("Tamil fallback metadata", () => {
  it("detects Tamil Unicode without treating the fallback note as content", () => {
    expect(containsTamil("filter coffee")).toBe(false);
    expect(containsTamil(labels.tamilUnicodeNote)).toBe(true);
    expect(containsTamil(undefined, "காபி")).toBe(true);
  });

  it("reports that standard PDF fonts cannot embed Tamil", () => {
    const fallback = buildTamilFallback(["காபி"], labels);

    expect(fallback.tamilFontRequired).toBe(true);
    expect(fallback.fallbackMode).toBe("unicode-fallback");
    expect(fallback.embeddedPdfFontSupport).toBe(false);
    expect(fallback.requiresTtfForEmbeddedPdf).toBe(true);
    expect(TAMIL_FALLBACK_CAPABILITIES.standardPdfFontEmbedding).toBe(false);
    expect(fallback.unicodeNote).toBe(labels.tamilUnicodeNote);
  });

  it("does not require a Tamil font for Latin-only content", () => {
    const fallback = buildTamilFallback(["filter coffee"], labels);

    expect(fallback.tamilFontRequired).toBe(false);
    expect(fallback.fallbackMode).toBe("not-needed");
  });
});
