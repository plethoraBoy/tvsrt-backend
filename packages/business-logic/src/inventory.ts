import type { Recipe } from "@restaurant-pos/types";

export interface ConsumptionLine {
  menuItemId: string;
  quantity: number;
  recipes: Recipe[];
}

export interface ConsumptionEntry {
  ingredientId: string;
  quantity: number;
  unit: string;
}

export interface InventoryLevel {
  ingredientId: string;
  quantity: number;
  unit: string;
}

export function roundQuantity(value: number, precision = 4): number {
  const factor = 10 ** precision;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function calculateConsumption(lines: ConsumptionLine[]): ConsumptionEntry[] {
  const totals = new Map<string, ConsumptionEntry>();

  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) throw new Error("inventory.invalidQuantity");
    const recipe = line.recipes.find((candidate) => candidate.menuItemId === line.menuItemId);
    if (!recipe) continue;

    for (const item of recipe.items) {
      const key = `${item.ingredientId}:${item.unit}`;
      const existing = totals.get(key);
      const consumed = roundQuantity(item.quantity * line.quantity);
      if (existing) {
        existing.quantity = roundQuantity(existing.quantity + consumed);
      } else {
        totals.set(key, {
          ingredientId: item.ingredientId,
          quantity: consumed,
          unit: item.unit
        });
      }
    }
  }

  return [...totals.values()];
}

export function applyInventoryMovement(
  levels: InventoryLevel[],
  consumption: ConsumptionEntry[],
  direction: "DEDUCT" | "RESTORE"
): InventoryLevel[] {
  const multiplier = direction === "DEDUCT" ? -1 : 1;
  const next = new Map(levels.map((level) => [`${level.ingredientId}:${level.unit}`, { ...level }]));

  for (const entry of consumption) {
    const key = `${entry.ingredientId}:${entry.unit}`;
    const level = next.get(key);
    if (!level) continue;
    level.quantity = roundQuantity(level.quantity + entry.quantity * multiplier);
  }

  return [...next.values()];
}

export function findLowStock(levels: InventoryLevel[], minimums: Record<string, number>): InventoryLevel[] {
  return levels.filter((level) => level.quantity <= (minimums[level.ingredientId] ?? 0));
}
