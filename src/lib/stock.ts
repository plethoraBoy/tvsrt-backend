import type { Prisma } from "@prisma/client";
import { randomUUID } from "crypto";
import { D, str } from "../nest/common/money.js";

export const ORDER_STOCK_REVERSAL_REASON = "ORDER_REVERSAL";

export function orderStockReversalReason(orderId: string): string {
  return `${ORDER_STOCK_REVERSAL_REASON}:${orderId}`;
}

interface RecipeBackedOrder {
  id: string;
  branchId: string;
  items: Array<{
    quantity: Prisma.Decimal | number;
    menuItem: {
      recipes: Array<{
        items: Array<{ ingredientId: string; quantity: Prisma.Decimal }>;
      }>;
    } | null;
  }>;
}

/**
 * Return recipe consumption to inventory once per order. A unique Setting row
 * keyed `stock.reversal.v1:<orderId>` is the atomic claim. Older orders only
 * have the legacy `ORDER_REVERSAL:<orderId>` StockAdjustment marker, so that
 * marker is honoured and migrated into the new claim without re-crediting.
 */
export async function reverseOrderStock(
  tx: Prisma.TransactionClient,
  order: RecipeBackedOrder,
  userId?: string | null
): Promise<boolean> {
  const reason = orderStockReversalReason(order.id);
  // Atomic claim inside the caller's transaction. A unique Setting row is a
  // durable marker; concurrent cancellations/refunds cannot both credit stock.
  const claimKey = `stock.reversal.v1:${order.id}`;
  const claimed = await tx.$executeRaw`INSERT INTO "Setting" ("id", "key", "value")
    VALUES (${randomUUID()}, ${claimKey}, ${JSON.stringify({ orderId: order.id, createdAt: new Date().toISOString() })})
    ON CONFLICT ("key") DO NOTHING`;
  if (claimed === 0) return false;

  // Orders cancelled before the Setting claim existed already have a legacy
  // adjustment marker. Record the new claim, but do not credit stock twice.
  const legacyMarker = await tx.stockAdjustment.findFirst({
    where: { reason },
    select: { id: true },
  });
  if (legacyMarker) return false;

  const consumption = new Map<string, Prisma.Decimal>();
  for (const item of order.items) {
    for (const recipe of item.menuItem?.recipes ?? []) {
      for (const recipeItem of recipe.items) {
        const quantity = D(recipeItem.quantity).times(D(item.quantity));
        const previous = consumption.get(recipeItem.ingredientId) ?? D(0);
        consumption.set(recipeItem.ingredientId, previous.plus(quantity));
      }
    }
  }

  for (const [ingredientId, quantity] of consumption) {
    await tx.inventory.upsert({
      where: { branchId_ingredientId: { branchId: order.branchId, ingredientId } },
      update: { quantity: { increment: str(quantity) } },
      create: { branchId: order.branchId, ingredientId, quantity: str(quantity) },
    });
    await tx.stockAdjustment.create({
      data: {
        branchId: order.branchId,
        ingredientId,
        type: "REVERSAL",
        quantity: str(quantity),
        reason,
        userId: userId ?? null,
      },
    });
  }

  return consumption.size > 0;
}
