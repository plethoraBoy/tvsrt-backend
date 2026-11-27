import "regenerator-runtime/runtime";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import type { PDFDocument } from "pdf-lib";

export type ReceiptFontFile = "regular" | "bold";

const FONT_FILES: Record<ReceiptFontFile, string> = {
  regular: "NotoSansTamil-Regular.ttf",
  bold: "NotoSansTamil-Bold.ttf",
};

const fontCache = new Map<ReceiptFontFile, Uint8Array>();

function candidatePaths(file: string): string[] {
  const assets = path.join("assets", "fonts", file);
  return [
    path.resolve(process.cwd(), assets),
    path.resolve(__dirname, "..", "..", "..", assets),
    path.resolve(__dirname, "..", "..", assets),
    path.resolve(__dirname, "..", "..", "..", "..", assets),
  ];
}

export function resolveReceiptFontPath(file: ReceiptFontFile): string | undefined {
  return candidatePaths(FONT_FILES[file]).find((candidate) => existsSync(candidate));
}

export function readReceiptFont(file: ReceiptFontFile): Uint8Array | undefined {
  const cached = fontCache.get(file);
  if (cached) return cached;

  const fontPath = resolveReceiptFontPath(file);
  if (!fontPath) return undefined;

  const bytes = new Uint8Array(readFileSync(fontPath));
  fontCache.set(file, bytes);
  return bytes;
}

export function registerReceiptFontkit(document: PDFDocument): void {
  document.registerFontkit(fontkit);
}
