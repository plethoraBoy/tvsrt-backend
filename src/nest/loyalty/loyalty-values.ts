import { BadRequestException } from "@nestjs/common";
import { D, type Numeric } from "../common/money";

export const DEFAULT_LOYALTY_RESTAURANT_ID = "default";

export interface LoyaltyConfigValues {
  earnRate: string;
  redeemRate: string;
  minRedeemPoints: number;
  expiryDays: number;
  active: boolean;
}

export const DEFAULT_LOYALTY_CONFIG: LoyaltyConfigValues = {
  earnRate: "0.02",
  redeemRate: "1",
  minRedeemPoints: 100,
  expiryDays: 365,
  active: true,
};

function readRate(value: unknown, key: string): string {
  if (typeof value !== "string" && typeof value !== "number") {
    throw new BadRequestException(`${key} must be a number`);
  }
  let rate;
  try {
    rate = D(value);
  } catch {
    throw new BadRequestException(`${key} must be a number`);
  }
  if (!rate.isFinite() || rate.lt(0)) throw new BadRequestException(`${key} cannot be negative`);
  return rate.toString();
}

function readInteger(value: unknown, key: string, minimum: number): number {
  const parsed = typeof value === "string" ? Number(value) : value;
  if (typeof parsed !== "number" || !Number.isInteger(parsed) || parsed < minimum) {
    throw new BadRequestException(`${key} must be an integer greater than or equal to ${minimum}`);
  }
  return parsed;
}

/** Validate a partial loyalty config update; omitted fields keep their values. */
export function parseLoyaltyConfigPatch(body: Record<string, unknown>): Partial<LoyaltyConfigValues> {
  const patch: Partial<LoyaltyConfigValues> = {};
  if ("earnRate" in body) patch.earnRate = readRate(body.earnRate, "earnRate");
  if ("redeemRate" in body) patch.redeemRate = readRate(body.redeemRate, "redeemRate");
  if ("minRedeemPoints" in body) patch.minRedeemPoints = readInteger(body.minRedeemPoints, "minRedeemPoints", 0);
  if ("expiryDays" in body) patch.expiryDays = readInteger(body.expiryDays, "expiryDays", 1);
  if ("active" in body) {
    if (typeof body.active !== "boolean") throw new BadRequestException("active must be a boolean");
    patch.active = body.active;
  }
  return patch;
}

export interface LoyaltyConfigRow {
  restaurantId: string;
  earnRate: Numeric;
  redeemRate: Numeric;
  minRedeemPoints: number;
  expiryDays: number;
  active: boolean;
  updatedAt: Date;
}

export function loyaltyConfigResponse(row: LoyaltyConfigRow) {
  return {
    restaurantId: row.restaurantId,
    earnRate: D(row.earnRate).toNumber(),
    redeemRate: D(row.redeemRate).toNumber(),
    minRedeemPoints: row.minRedeemPoints,
    expiryDays: row.expiryDays,
    active: row.active,
    updatedAt: row.updatedAt.toISOString(),
  };
}
