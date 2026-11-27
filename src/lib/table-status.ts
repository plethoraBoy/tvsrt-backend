import type { Prisma } from "@prisma/client";
import { isActiveOrderStatus } from "../nest/floors/order-status.js";
import { groupForTable, MERGE_SETTING_PREFIX, parseMergeGroups } from "../nest/floors/merge-state.js";

/**
 * Recompute a dining table from its active orders and merge group.
 *
 * Completion, cancellation and payment settlement must never blindly mark a
 * table AVAILABLE: another active order or a merge group can still own it.
 */
export async function recomputeTableStatus(
  tx: Prisma.TransactionClient,
  tableId: string | null
): Promise<void> {
  if (!tableId) return;
  const table = await tx.diningTable.findUnique({ where: { id: tableId } });
  if (!table) return;

  const settings = await tx.setting.findMany({ where: { key: { startsWith: MERGE_SETTING_PREFIX } } });
  const groups = settings.flatMap((setting) => parseMergeGroups(setting.value));
  const group = groupForTable(groups, tableId);
  if (group && group.primaryTableId !== tableId) {
    await tx.diningTable.update({ where: { id: tableId }, data: { status: "MERGED" } });
    return;
  }

  const orders = await tx.order.findMany({
    where: { tableId, deletedAt: null },
    select: { status: true },
  });
  const active = orders.some((order) => isActiveOrderStatus(order.status));
  await tx.diningTable.update({
    where: { id: tableId },
    data: { status: active ? "OCCUPIED" : "AVAILABLE" },
  });
}
