import { BadRequestException } from "@nestjs/common";
import { Decimal } from "@prisma/client/runtime/library";
import { D } from "../common/money";

export const BATCH_QUANTITY_PLACES = 3;
export const BATCH_COST_PLACES = 2;

/** Quantities are stored with three decimal places; money with two. */
export function decimalString(value: Decimal, places = BATCH_QUANTITY_PLACES): string {
  return D(value)
    .toDecimalPlaces(places, Decimal.ROUND_HALF_UP)
    .toFixed(places);
}

function parseDecimal(
  value: string | number,
  label: string,
  places: number,
  allowZero: boolean,
): Decimal {
  const raw = typeof value === "string" ? value.trim() : value;
  if (typeof raw === "string" && raw.length === 0) {
    throw new BadRequestException(`${label} is required`);
  }

  let parsed: Decimal;
  try {
    parsed = D(raw);
  } catch {
    throw new BadRequestException(`${label} must be a valid number`);
  }
  if (!parsed.isFinite()) throw new BadRequestException(`${label} must be a finite number`);
  if (parsed.isNegative() || (!allowZero && parsed.isZero())) {
    throw new BadRequestException(`${label} must be ${allowZero ? "non-negative" : "positive"}`);
  }
  if (parsed.decimalPlaces() > places) {
    throw new BadRequestException(`${label} supports at most ${places} decimal places`);
  }
  return parsed;
}

export function parseBatchQuantity(value: string | number, label = "quantity"): Decimal {
  return parseDecimal(value, label, BATCH_QUANTITY_PLACES, false);
}

export function parseBatchCost(value: string | number | null | undefined): Decimal | null {
  if (value === null || value === undefined) return null;
  return parseDecimal(value, "unitCost", BATCH_COST_PLACES, true);
}

/** Accept a date-only value without letting local timezones shift the day. */
export function parseBatchDate(value: string, label: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException(`${label} must be a YYYY-MM-DD date`);
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException(`${label} must be a valid date`);
  }
  return parsed;
}

export function utcDayStart(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

/** Whole days between two UTC dates, safe across daylight-saving boundaries. */
export function daysBetweenDates(from: Date, to: Date): number {
  return Math.round((utcDayStart(to).getTime() - utcDayStart(from).getTime()) / 86_400_000);
}
