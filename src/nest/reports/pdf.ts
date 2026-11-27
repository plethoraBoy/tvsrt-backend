import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { translate, type Locale } from "../common/i18n";
import { buildCsvWithBom, type CsvCell } from "./csv";

const PAGE_WIDTH = 841.89;
const PAGE_HEIGHT = 595.28;
const MARGIN = 36;
const FONT_SIZE = 8;
const LINE_HEIGHT = 11;
const MIN_COLUMN_WIDTH = 58;

function displayValue(value: CsvCell): string {
  const text = value === null || value === undefined ? "" : String(value);
  return text
    .replace(/\p{Script=Tamil}+/gu, "[Tamil]")
    .replace(/[^\x20-\x7E]/gu, "?");
}

function containsTamil(rows: readonly (readonly CsvCell[])[]): boolean {
  return rows.some((row) =>
    row.some((value) => typeof value === "string" && /\p{Script=Tamil}/u.test(value))
  );
}

function wrapText(text: string, font: PDFFont, maxWidth: number): string[] {
  const words = text.split(/\s+/u).filter((word) => word.length > 0);
  if (words.length === 0) return [""];

  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current.length === 0 ? word : `${current} ${word}`;
    if (font.widthOfTextAtSize(candidate, FONT_SIZE) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current.length > 0) {
      lines.push(current);
      current = "";
    }
    let chunk = "";
    for (const character of word) {
      const next = `${chunk}${character}`;
      if (chunk.length > 0 && font.widthOfTextAtSize(next, FONT_SIZE) > maxWidth) {
        lines.push(chunk);
        chunk = character;
      } else {
        chunk = next;
      }
    }
    current = chunk;
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

function columnWidths(
  rows: readonly (readonly CsvCell[])[],
  font: PDFFont,
  columnCount: number
): number[] {
  const usable = PAGE_WIDTH - MARGIN * 2;
  const raw = Array.from({ length: columnCount }, (_, index) => {
    const longest = rows.reduce((width, row) => {
      const text = displayValue(row[index]);
      return Math.max(width, font.widthOfTextAtSize(text, FONT_SIZE));
    }, 0);
    return Math.max(MIN_COLUMN_WIDTH, Math.min(rawMax(usable, columnCount), longest + 12));
  });
  const total = raw.reduce((sum, width) => sum + width, 0);
  return raw.map((width) => (width / total) * usable);
}

function rawMax(usableWidth: number, columnCount: number): number {
  return Math.max(MIN_COLUMN_WIDTH, usableWidth / Math.max(1, Math.ceil(columnCount / 2)));
}

function rowLines(
  cells: readonly CsvCell[],
  widths: readonly number[],
  font: PDFFont
): string[][] {
  return widths.map((width, index) => wrapText(displayValue(cells[index]), font, width - 8));
}

function rowHeight(lines: readonly (readonly string[])[]): number {
  return Math.max(...lines.map((column) => column.length)) * LINE_HEIGHT;
}

function drawRow(
  page: PDFPage,
  lines: readonly (readonly string[])[],
  widths: readonly number[],
  font: PDFFont,
  y: number,
  bold: boolean
): void {
  let x = MARGIN;

  lines.forEach((column, index) => {
    for (let lineIndex = 0; lineIndex < column.length; lineIndex += 1) {
      const line = column[lineIndex];
      if (line.length === 0) continue;
      page.drawText(line, {
        x: x + 4,
        y: y - FONT_SIZE - lineIndex * LINE_HEIGHT,
        size: FONT_SIZE,
        font,
        color: rgb(bold ? 0.1 : 0.15, bold ? 0.2 : 0.15, bold ? 0.35 : 0.15),
      });
    }
    x += widths[index] ?? MIN_COLUMN_WIDTH;
  });
}

/** Builds an A4 landscape PDF report and embeds the exact UTF-8 rows as a CSV attachment. */
export async function buildReportPdf(
  title: string,
  rows: readonly (readonly CsvCell[])[],
  attachmentName: string,
  locale: Locale = "en"
): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const boldFont = await document.embedFont(StandardFonts.HelveticaBold);
  const columnCount = rows.reduce((maximum, row) => Math.max(maximum, row.length), 1);
  const widths = columnWidths(rows, font, columnCount);
  const hasTamil = containsTamil(rows);
  const [header, ...body] = rows;

  let page = document.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;
  page.drawText(displayValue(title), {
    x: MARGIN,
    y: y - 14,
    size: 14,
    font: boldFont,
    color: rgb(0.1, 0.2, 0.35),
  });
  y -= 34;
  if (hasTamil) {
    // Standard PDF fonts cannot encode Tamil; explain the UTF-8 attachment in ASCII.
    page.drawText(displayValue(translate(locale, "reports.export.tamilNote")), {
      x: MARGIN,
      y: y - FONT_SIZE,
      size: FONT_SIZE,
      font,
      color: rgb(0.4, 0.35, 0.1),
    });
    y -= LINE_HEIGHT * 2;
  }

  const drawHeader = () => {
    if (!header) return;
    const lines = rowLines(header, widths, boldFont);
    drawRow(page, lines, widths, boldFont, y, true);
    y -= rowHeight(lines) + 4;
  };

  const newPage = () => {
    page = document.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = PAGE_HEIGHT - MARGIN;
    drawHeader();
  };

  drawHeader();

  for (const row of body) {
    const lines = rowLines(row, widths, font);
    const height = rowHeight(lines) + 4;
    if (y - height < MARGIN) newPage();
    drawRow(page, lines, widths, font, y, false);
    y -= height;
  }

  await document.attach(Buffer.from(buildCsvWithBom(rows), "utf8"), attachmentName, {
    mimeType: "text/csv; charset=utf-8",
    description: translate(locale, "reports.export.attachmentDescription"),
  });
  document.setTitle(displayValue(title), { showInWindowTitleBar: true });

  return document.save({ useObjectStreams: false });
}
