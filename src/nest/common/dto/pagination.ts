import { BadRequestException } from "@nestjs/common";

export interface PaginationInput {
  page?: unknown;
  pageSize?: unknown;
}

export interface Pagination {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
}

const DEFAULT_PAGE_SIZE = 50;

function present(value: unknown): boolean {
  return value !== undefined && value !== null && value !== "";
}

function positiveInteger(value: unknown, name: string): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new BadRequestException(`${name} must be a positive integer`);
  }
  return parsed;
}

/**
 * Absent page/pageSize means "legacy behaviour" (no explicit pagination).
 * When either is supplied the caller gets skip/take and must send X-Total-Count.
 */
export function resolvePagination(input: PaginationInput): Pagination | null {
  if (!present(input.page) && !present(input.pageSize)) return null;
  const page = present(input.page) ? positiveInteger(input.page, "page") : 1;
  const pageSize = present(input.pageSize) ? positiveInteger(input.pageSize, "pageSize") : DEFAULT_PAGE_SIZE;
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export function parseDateFilter(value: string | undefined, name: "from" | "to"): Date | undefined {
  if (!present(value)) return undefined;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new BadRequestException(`${name} must be a valid date`);
  return date;
}

/** createdAt range shared by the paged menu and order list endpoints. */
export function createdAtRange(
  from: Date | undefined,
  to: Date | undefined
): { createdAt: { gte?: Date; lte?: Date } } | Record<string, never> {
  if (!from && !to) return {};
  return { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } };
}
