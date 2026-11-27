import { D, type Numeric } from "../common/money";

export interface ReorderSource {
  branchId: string;
  ingredientId: string;
  name: string;
  unit?: string | null;
  current: Numeric;
  reorderPoint: Numeric;
  minStock?: Numeric;
  leadTimeDays: number;
}

export interface ReorderAlert {
  ingredientId: string;
  name: string;
  branchId: string;
  current: number;
  reorderPoint: number;
  leadTimeDays: number;
  suggestedOrderQty: number;
}

/**
 * Suggest enough stock to get back to the larger of the reorder point and the
 * historical minimum. Lead time is reported so operators can size the order.
 */
export function suggestedOrderQty(current: Numeric, reorderPoint: Numeric, minStock: Numeric = 0): number {
  const currentValue = D(current);
  const target = D(reorderPoint).gt(D(minStock)) ? D(reorderPoint) : D(minStock);
  const suggestion = target.minus(currentValue);
  return suggestion.lte(0) ? 0 : suggestion.toNumber();
}

export function buildReorderAlerts(rows: ReorderSource[]): ReorderAlert[] {
  return rows
    .filter((row) => D(row.current).lte(D(row.reorderPoint)))
    .map((row) => ({
      ingredientId: row.ingredientId,
      name: row.name,
      branchId: row.branchId,
      current: D(row.current).toNumber(),
      reorderPoint: D(row.reorderPoint).toNumber(),
      leadTimeDays: row.leadTimeDays,
      suggestedOrderQty: suggestedOrderQty(row.current, row.reorderPoint, row.minStock ?? 0),
    }));
}
