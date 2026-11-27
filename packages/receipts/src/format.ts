import type { MoneyValue, ReceiptLabels } from "./types";

export function textLength(value: string): number {
  return Array.from(value).length;
}

export function formatMoney(value: MoneyValue, labels: Pick<ReceiptLabels, "currencySymbol">): string {
  return `${labels.currencySymbol}${value}`;
}

/** Wraps on word boundaries and splits words that cannot fit a single row. */
export function wrapText(value: string, columns: number): string[] {
  if (columns < 1) return [""];

  const output: string[] = [];
  for (const paragraph of value.split(/\r?\n/u)) {
    const words = paragraph.split(/\s+/u).filter((word) => word.length > 0);
    if (words.length === 0) {
      output.push("");
      continue;
    }

    let current = "";
    for (const word of words) {
      const candidate = current.length === 0 ? word : `${current} ${word}`;
      if (textLength(candidate) <= columns) {
        current = candidate;
        continue;
      }
      if (current.length > 0) {
        output.push(current);
        current = "";
      }
      if (textLength(word) <= columns) {
        current = word;
        continue;
      }
      const points = Array.from(word);
      for (let index = 0; index < points.length; index += columns) {
        output.push(points.slice(index, index + columns).join(""));
      }
    }
    if (current.length > 0) output.push(current);
  }
  return output;
}

export function padEndToWidth(value: string, width: number): string {
  const length = textLength(value);
  return length >= width ? value : `${value}${" ".repeat(width - length)}`;
}

export function centerText(value: string, columns: number): string {
  const points = Array.from(value);
  if (points.length >= columns) return points.slice(0, columns).join("");
  const padding = Math.floor((columns - points.length) / 2);
  return `${" ".repeat(padding)}${value}`;
}

export function rule(columns: number, character = "-"): string {
  return character.repeat(Math.max(0, columns));
}

/** Produces rows whose printable length never exceeds `columns`. */
export function formatColumns(left: string, right: string, columns: number): string[] {
  if (columns < 1) return [""];
  if (textLength(right) >= columns) return wrapText(right, columns);

  const leftWidth = Math.max(1, columns - textLength(right) - 1);
  return wrapText(left, leftWidth).map((line, index) => {
    const prefix = padEndToWidth(index === 0 ? line : "", leftWidth);
    const row = index === 0 ? `${prefix}${right}` : prefix;
    return row.trimEnd();
  });
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&#39;");
}

/** Replaces characters a standard PDF base font cannot encode with "?". */
export function sanitizeForStandardFont(value: string): string {
  return Array.from(value)
    .map((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint < 32 || codePoint > 255 ? "?" : character;
    })
    .join("");
}
