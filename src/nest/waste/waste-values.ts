import { BadRequestException } from "@nestjs/common";
import { D, str, type Numeric } from "../common/money";

export interface WasteInput {
  branchId: string;
  ingredientId: string;
  batchId: string | null;
  quantity: string;
  reason: string | null;
}

export interface WasteQuery {
  branchId?: string;
  from?: Date;
  to?: Date;
  take: number;
}

function requiredString(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new BadRequestException(`${key} must be a non-empty string`);
  }
  return value.trim();
}

function positiveDecimal(value: unknown, label: string): string {
  if (typeof value !== "string" && typeof value !== "number") {
    throw new BadRequestException(`${label} must be a number`);
  }
  let quantity;
  try {
    quantity = D(value);
  } catch {
    throw new BadRequestException(`${label} must be a number`);
  }
  if (!quantity.isFinite() || quantity.lte(0)) {
    throw new BadRequestException(`${label} must be greater than zero`);
  }
  return quantity.toString();
}

export function parseWasteBody(body: Record<string, unknown>): WasteInput {
  const batchId = body.batchId;
  if (batchId !== undefined && batchId !== null && typeof batchId !== "string") {
    throw new BadRequestException("batchId must be a string");
  }
  const reason = body.reason;
  if (reason !== undefined && reason !== null && typeof reason !== "string") {
    throw new BadRequestException("reason must be a string");
  }
  return {
    branchId: requiredString(body, "branchId"),
    ingredientId: requiredString(body, "ingredientId"),
    batchId: typeof batchId === "string" && batchId.trim() ? batchId.trim() : null,
    quantity: positiveDecimal(body.quantity, "quantity"),
    reason: typeof reason === "string" && reason.trim() ? reason.trim() : null,
  };
}

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MIN_FILTER_YEAR = 1900;
const MAX_FILTER_YEAR = 2100;

function dateBound(value: string | undefined, endOfDay: boolean): Date | undefined {
  if (!value) return undefined;
  const match = DATE_ONLY_PATTERN.exec(value);
  if (!match) throw new BadRequestException("Invalid date filter");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < MIN_FILTER_YEAR || year > MAX_FILTER_YEAR) {
    throw new BadRequestException("Invalid date filter");
  }
  const date = new Date(
    Date.UTC(year, month - 1, day, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0),
  );
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new BadRequestException("Invalid date filter");
  }
  return date;
}

export function parseWasteQuery(query: Record<string, unknown>): WasteQuery {
  const branchId = typeof query.branchId === "string" && query.branchId.trim() ? query.branchId.trim() : undefined;
  const from = dateBound(typeof query.from === "string" ? query.from : undefined, false);
  const to = dateBound(typeof query.to === "string" ? query.to : undefined, true);
  if (from && to && from.getTime() > to.getTime()) {
    throw new BadRequestException("from must be before to");
  }
  const takeRaw = typeof query.take === "string" ? Number(query.take) : 100;
  const take = Number.isInteger(takeRaw) && takeRaw > 0 ? Math.min(takeRaw, 500) : 100;
  return { branchId, from, to, take };
}

/** Batch cost wins over the ingredient catalogue cost when a lot is known. */
export function wasteUnitCost(batchUnitCost: Numeric | null | undefined, ingredientCost: Numeric): string {
  return D(batchUnitCost ?? ingredientCost).toString();
}

export function wastageCost(quantity: Numeric, unitCost: Numeric): string {
  return str(D(quantity).times(D(unitCost)));
}
