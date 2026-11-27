import { resolveLocale, type Locale } from "../common/i18n";

export interface ReportQuery {
  [key: string]: string | string[] | undefined;
}

export type ReportFormat = "json" | "csv" | "xlsx" | "pdf";
export type ReportExportFormat = Exclude<ReportFormat, "json">;
export type ReportDefaultRange = "none" | "today" | "last30Days";

export const REPORT_EXPORT_FORMATS: readonly ReportExportFormat[] = ["csv", "xlsx", "pdf"];

export function isReportExportFormat(value: string): value is ReportExportFormat {
  return REPORT_EXPORT_FORMATS.some((format) => format === value);
}

function isReportFormat(value: string): value is ReportFormat {
  return value === "json" || isReportExportFormat(value);
}

export type ReportSortColumn = "createdAt" | "orderNumber" | "total";
export type ReportSortDirection = "asc" | "desc";

export interface ReportFilters {
  from?: Date;
  to?: Date;
  branchId?: string;
  categoryId?: string;
  search?: string;
  sortBy: ReportSortColumn;
  sortDir: ReportSortDirection;
  page: number;
  pageSize: number;
  format: ReportFormat;
  locale: Locale;
}

export interface ParseReportFiltersOptions {
  defaultRange?: ReportDefaultRange;
  defaultPageSize?: number;
  maxPageSize?: number;
  defaultFormat?: ReportFormat;
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function queryValue(query: ReportQuery, key: string): string | undefined {
  const value = query[key];
  const text = Array.isArray(value) ? value[0] : value;
  return text?.trim() || undefined;
}

function parseDate(value: string, endOfDay: boolean): Date {
  const match = DATE_PATTERN.exec(value);
  if (!match) throw new Error("report.invalidDate");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw new Error("report.invalidDate");
  }
  return date;
}

function parsePositiveInteger(value: string | undefined, fallback: number, maximum: number): number {
  if (!value) return fallback;
  if (!/^\d+$/.test(value)) throw new Error("report.invalidPagination");
  const parsed = Number(value);
  if (parsed < 1 || parsed > maximum) throw new Error("report.invalidPagination");
  return parsed;
}

function defaultRange(range: ReportDefaultRange): { from?: Date; to?: Date } {
  const now = new Date();
  if (range === "today") {
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const to = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return { from, to };
  }
  if (range === "last30Days") {
    return { from: new Date(now.getTime() - 30 * 86400000), to: now };
  }
  return {};
}

/** Pure parser shared by all report endpoints; throws stable error codes for bad input. */
export function parseReportFilters(query: ReportQuery, options: ParseReportFiltersOptions = {}): ReportFilters {
  const defaultPageSize = options.defaultPageSize ?? 10;
  const maxPageSize = options.maxPageSize ?? 100;
  const fallbackRange = defaultRange(options.defaultRange ?? "none");

  const fromText = queryValue(query, "from");
  const toText = queryValue(query, "to");
  const from = fromText ? parseDate(fromText, false) : fallbackRange.from;
  const to = toText ? parseDate(toText, true) : fallbackRange.to;
  if (from && to && from.getTime() > to.getTime()) throw new Error("report.invalidDateRange");

  const formatText = queryValue(query, "format");
  if (formatText && !isReportFormat(formatText)) throw new Error("report.invalidFormat");

  const sortBy = queryValue(query, "sortBy") ?? "createdAt";
  if (sortBy !== "createdAt" && sortBy !== "orderNumber" && sortBy !== "total") {
    throw new Error("report.invalidSort");
  }
  const sortDir = queryValue(query, "sortDir") ?? "desc";
  if (sortDir !== "asc" && sortDir !== "desc") throw new Error("report.invalidSort");

  const search = queryValue(query, "search");

  return {
    from,
    to,
    branchId: queryValue(query, "branchId"),
    categoryId: queryValue(query, "categoryId"),
    search: search?.slice(0, 120),
    sortBy,
    sortDir,
    page: parsePositiveInteger(queryValue(query, "page"), 1, 100000),
    pageSize: parsePositiveInteger(queryValue(query, "pageSize"), defaultPageSize, maxPageSize),
    format: formatText && isReportFormat(formatText) ? formatText : options.defaultFormat ?? "json",
    locale: resolveLocale(queryValue(query, "locale")),
  };
}
