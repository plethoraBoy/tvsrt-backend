import { BadRequestException } from "@nestjs/common";
import { Decimal } from "@prisma/client/runtime/library";
import { D } from "../common/money";

/** Inventory quantities use three places; purchase money uses two. */
export const STOCK_QUANTITY_PLACES = 3;
export const STOCK_MONEY_PLACES = 2;

export type NumericInput = string | number | Decimal;

function parseDecimal(
  value: NumericInput,
  label: string,
  places: number,
  options: { allowNegative?: boolean; allowZero?: boolean } = {}
): Decimal {
  const raw = typeof value === "string" ? value.trim() : value;
  if (raw === "" || raw === null || raw === undefined) {
    throw new BadRequestException(`${label} is required`);
  }
  if (typeof raw === "number" && !Number.isFinite(raw)) {
    throw new BadRequestException(`${label} must be a finite number`);
  }
  let parsed: Decimal;
  try {
    parsed = D(raw as Decimal.Value);
  } catch {
    throw new BadRequestException(`${label} must be a valid decimal number`);
  }
  if (!parsed.isFinite()) throw new BadRequestException(`${label} must be a finite number`);
  if (!options.allowNegative && parsed.isNegative()) {
    throw new BadRequestException(`${label} must not be negative`);
  }
  if (!options.allowZero && parsed.isZero()) {
    throw new BadRequestException(`${label} must be greater than zero`);
  }
  if (parsed.decimalPlaces() > places) {
    throw new BadRequestException(`${label} supports at most ${places} decimal places`);
  }
  return parsed;
}

export function parseStockQuantity(value: NumericInput, label = "quantity"): Decimal {
  return parseDecimal(value, label, STOCK_QUANTITY_PLACES, { allowZero: false });
}

export function parseSignedStockQuantity(value: NumericInput, label = "quantity"): Decimal {
  return parseDecimal(value, label, STOCK_QUANTITY_PLACES, { allowNegative: true, allowZero: false });
}

export function parseStockMoney(value: NumericInput, label = "amount"): Decimal {
  return parseDecimal(value, label, STOCK_MONEY_PLACES, { allowZero: true });
}

export function parseTaxRate(value: NumericInput | null | undefined): Decimal {
  if (value === null || value === undefined || value === "") return new Decimal(0);
  const rate = parseDecimal(value as NumericInput, "taxRate", STOCK_MONEY_PLACES, { allowZero: true });
  if (rate.gt(100)) throw new BadRequestException("taxRate must be between 0 and 100");
  return rate;
}

export function quantityString(value: NumericInput): string {
  return D(value as Decimal.Value)
    .toDecimalPlaces(STOCK_QUANTITY_PLACES, Decimal.ROUND_HALF_UP)
    .toFixed(STOCK_QUANTITY_PLACES);
}

export function moneyString(value: NumericInput): string {
  return D(value as Decimal.Value)
    .toDecimalPlaces(STOCK_MONEY_PLACES, Decimal.ROUND_HALF_UP)
    .toFixed(STOCK_MONEY_PLACES);
}

export function requiredIdentifier(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new BadRequestException(`${label} is required`);
  }
  const trimmed = value.trim();
  if (trimmed.length > 128) throw new BadRequestException(`${label} is too long`);
  return trimmed;
}
