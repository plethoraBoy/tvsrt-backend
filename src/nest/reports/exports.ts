import { translate, type Locale } from "../common/i18n";
import { buildCsvWithBom, type CsvCell } from "./csv";
import type { ReportExportFormat } from "./filters";
import { buildReportPdf } from "./pdf";
import { buildXlsx } from "./xlsx";

export const REPORT_EXPORT_CONTENT_TYPES: Record<ReportExportFormat, string> = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
};

export interface ReportFile {
  filename: string;
  contentType: string;
  body: string | Buffer;
}

export function isReportFile(value: unknown): value is ReportFile {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<ReportFile>;
  return (
    typeof candidate.filename === "string" &&
    typeof candidate.contentType === "string" &&
    (typeof candidate.body === "string" || Buffer.isBuffer(candidate.body))
  );
}

const REPORT_TITLE_KEYS: Readonly<Record<string, string>> = {
  "sales-report": "reports.export.titles.sales",
  "inventory-report": "reports.export.titles.inventory",
  "staff-report": "reports.export.titles.staff",
  "summary-report": "reports.export.titles.summary",
};

/** Renders a report file with locale-aware PDF text; CSV/XLSX carry the localized rows supplied by the service. */
export async function renderReportFile(
  baseName: string,
  format: ReportExportFormat,
  rows: readonly (readonly CsvCell[])[],
  locale: Locale = "en"
): Promise<ReportFile> {
  const filename = `${baseName}.${format}`;
  if (format === "xlsx") {
    return { filename, contentType: REPORT_EXPORT_CONTENT_TYPES.xlsx, body: buildXlsx(rows) };
  }
  if (format === "pdf") {
    const titleKey = REPORT_TITLE_KEYS[baseName];
    const title = titleKey ? translate(locale, titleKey) : baseName.replace(/-/gu, " ");
    const body = await buildReportPdf(title, rows, `${baseName}.csv`, locale);
    return { filename, contentType: REPORT_EXPORT_CONTENT_TYPES.pdf, body: Buffer.from(body) };
  }
  return { filename, contentType: REPORT_EXPORT_CONTENT_TYPES.csv, body: buildCsvWithBom(rows) };
}
