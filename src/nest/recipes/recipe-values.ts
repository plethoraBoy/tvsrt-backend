import { BadRequestException } from "@nestjs/common";
import { D, str, type Numeric } from "../common/money";

export interface RecipeItemInput {
  ingredientId: string;
  quantity: Numeric;
  unit: string;
}

export interface RecipeInput {
  menuItemId: string;
  name: string | null;
  items: RecipeItemInput[];
}

interface CostedItem {
  quantity: Numeric;
  ingredient: { costPerUnit: Numeric } | null | undefined;
}

function requiredString(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new BadRequestException(`${key} must be a non-empty string`);
  }
  return value.trim();
}

function readQuantity(value: unknown): Numeric {
  if (typeof value !== "string" && typeof value !== "number") {
    throw new BadRequestException("Recipe item quantity must be a number");
  }
  let quantity;
  try {
    quantity = D(value);
  } catch {
    throw new BadRequestException("Recipe item quantity must be a number");
  }
  if (!quantity.isFinite() || quantity.lte(0)) {
    throw new BadRequestException("Recipe item quantity must be greater than zero");
  }
  return quantity.toString();
}

function parseItems(value: unknown): RecipeItemInput[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new BadRequestException("items must be a non-empty array");
  }
  return value.map((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new BadRequestException(`items[${index}] must be an object`);
    }
    const item = raw as Record<string, unknown>;
    return {
      ingredientId: requiredString(item, "ingredientId"),
      quantity: readQuantity(item.quantity),
      unit: requiredString(item, "unit"),
    };
  });
}

function optionalName(body: Record<string, unknown>): string | null {
  const value = body.name;
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new BadRequestException("name must be a string");
  return value.trim() || null;
}

/** Validate a full recipe create payload. */
export function parseRecipeInput(body: Record<string, unknown>): RecipeInput {
  return {
    menuItemId: requiredString(body, "menuItemId"),
    name: optionalName(body),
    items: parseItems(body.items),
  };
}

/** Validate a partial recipe update payload; omitted fields are left unchanged. */
export function parseRecipeUpdate(body: Record<string, unknown>): Partial<RecipeInput> {
  const patch: Partial<RecipeInput> = {};
  if ("menuItemId" in body) patch.menuItemId = requiredString(body, "menuItemId");
  if ("name" in body) patch.name = optionalName(body);
  if ("items" in body) patch.items = parseItems(body.items);
  return patch;
}

/** Sum quantity × ingredient.costPerUnit using exact decimal arithmetic. */
export function estimatedRecipeCost(items: CostedItem[]): string {
  const total = items.reduce(
    (sum, item) => sum.plus(D(item.quantity).times(D(item.ingredient?.costPerUnit ?? 0))),
    D(0)
  );
  return str(total);
}
