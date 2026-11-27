import { BadRequestException } from "@nestjs/common";

export interface StationInput {
  name: string;
  code: string;
  active?: boolean;
  sortOrder?: number;
}

function requiredString(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new BadRequestException(`${key} must be a non-empty string`);
  }
  return value.trim();
}

function readBoolean(body: Record<string, unknown>, key: string): boolean {
  if (typeof body[key] !== "boolean") throw new BadRequestException(`${key} must be a boolean`);
  return body[key] as boolean;
}

function readSortOrder(value: unknown): number {
  const parsed = typeof value === "string" ? Number(value) : value;
  if (typeof parsed !== "number" || !Number.isInteger(parsed)) {
    throw new BadRequestException("sortOrder must be an integer");
  }
  return parsed;
}

export function parseStationCreate(body: Record<string, unknown>): StationInput {
  const input: StationInput = {
    name: requiredString(body, "name"),
    code: requiredString(body, "code"),
  };
  if ("active" in body) input.active = readBoolean(body, "active");
  if ("sortOrder" in body) input.sortOrder = readSortOrder(body.sortOrder);
  return input;
}

export function parseStationUpdate(body: Record<string, unknown>): Partial<StationInput> {
  const patch: Partial<StationInput> = {};
  if ("name" in body) patch.name = requiredString(body, "name");
  if ("code" in body) patch.code = requiredString(body, "code");
  if ("active" in body) patch.active = readBoolean(body, "active");
  if ("sortOrder" in body) patch.sortOrder = readSortOrder(body.sortOrder);
  return patch;
}
