import type { ReceiptLabels, TamilFallbackCapabilities, TamilFallbackMetadata } from "./types";

const TAMIL_SCRIPT = /\p{Script=Tamil}/u;

/** Honest capability metadata: standard PDF base fonts cannot embed Tamil. */
export const TAMIL_FALLBACK_CAPABILITIES: TamilFallbackCapabilities = {
  unicodeRange: "U+0B80-U+0BFF",
  standardPdfFontEmbedding: false,
  ttfRequiredForEmbeddedPdf: true,
  plainTextAndHtml: "unicode",
};

export function containsTamil(...values: ReadonlyArray<string | undefined>): boolean {
  return values.some((value) => typeof value === "string" && TAMIL_SCRIPT.test(value));
}

export function buildTamilFallback(
  values: ReadonlyArray<string | undefined>,
  labels: Pick<ReceiptLabels, "tamilScriptLabel" | "tamilUnicodeNote">
): TamilFallbackMetadata {
  const detectedTamil = containsTamil(...values);
  return {
    tamilFontRequired: detectedTamil,
    detectedTamil,
    fallbackMode: detectedTamil ? "unicode-fallback" : "not-needed",
    embeddedPdfFontSupport: false,
    requiresTtfForEmbeddedPdf: true,
    unicodeNote: labels.tamilUnicodeNote,
    scriptLabel: labels.tamilScriptLabel,
  };
}
