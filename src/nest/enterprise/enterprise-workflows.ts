import { BadRequestException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { EnterpriseDescriptor } from "./enterprise.registry";

type Tx = Prisma.TransactionClient;

export interface SideEffectMarker {
  kind: string;
  [key: string]: unknown;
}

export interface SideEffectResult {
  sideEffects: string;
  marker: SideEffectMarker | null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function numberField(value: unknown, label: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new BadRequestException(`${label} must be a finite number`);
  return parsed;
}

function identifierField(value: unknown, label: string): string {
  const parsed = typeof value === "string" ? value.trim() : "";
  if (!parsed) throw new BadRequestException(`${label} is required for this workflow`);
  return parsed;
}

async function writeAdjustment(
  tx: Tx,
  input: { branchId: string; ingredientId: string; quantity: number; reason: string; userId: string | null },
): Promise<void> {
  await tx.stockAdjustment.create({
    data: {
      branchId: input.branchId,
      ingredientId: input.ingredientId,
      type: "TRANSFER",
      quantity: input.quantity,
      reason: input.reason,
      userId: input.userId,
    },
  });
}

/** Undo the persisted effects of a previous version of a workflow record. */
async function reverseSideEffects(tx: Tx, marker: SideEffectMarker | null, actorId: string | null): Promise<void> {
  if (!marker) return;
  if (marker.kind === "stockTransfer") {
    const fromBranchId = String(marker.fromBranchId);
    const toBranchId = String(marker.toBranchId);
    const ingredientId = String(marker.ingredientId);
    const quantity = numberField(marker.quantity, "quantity");
    await tx.inventory.updateMany({
      where: { branchId: fromBranchId, ingredientId },
      data: { quantity: { increment: quantity } },
    });
    await tx.inventory.updateMany({
      where: { branchId: toBranchId, ingredientId },
      data: { quantity: { decrement: quantity } },
    });
    await writeAdjustment(tx, {
      branchId: fromBranchId,
      ingredientId,
      quantity,
      reason: "Reversal of edited enterprise stock transfer",
      userId: actorId,
    });
    await writeAdjustment(tx, {
      branchId: toBranchId,
      ingredientId,
      quantity: -quantity,
      reason: "Reversal of edited enterprise stock transfer",
      userId: actorId,
    });
    return;
  }
  if (marker.kind === "stockCount") {
    const branchId = String(marker.branchId);
    const ingredientId = String(marker.ingredientId);
    const previousQuantity = numberField(marker.previousQuantity, "previousQuantity");
    const countedQuantity = numberField(marker.countedQuantity, "countedQuantity");
    await tx.inventory.updateMany({
      where: { branchId, ingredientId },
      data: { quantity: previousQuantity },
    });
    await writeAdjustment(tx, {
      branchId,
      ingredientId,
      quantity: previousQuantity - countedQuantity,
      reason: "Reversal of edited enterprise stock count",
      userId: actorId,
    });
    return;
  }
  if (marker.kind === "cash" && marker.shiftId) {
    const delta = numberField(marker.delta, "delta");
    const shift = await tx.shift.findUnique({ where: { id: String(marker.shiftId) } });
    if (shift) {
      const closing = shift.closingCash === null ? shift.openingCash : shift.closingCash;
      await tx.shift.update({
        where: { id: shift.id },
        data: { closingCash: Number(closing) - delta },
      });
    }
  }
}

async function applyStockTransfer(tx: Tx, data: Record<string, unknown>, record: { branchId: string | null }, actorId: string | null): Promise<SideEffectResult> {
  const fromBranchId = identifierField(data.fromBranchId ?? record.branchId, "fromBranchId");
  const toBranchId = identifierField(data.toBranchId, "toBranchId");
  const ingredientId = identifierField(data.ingredientId, "ingredientId");
  const quantity = numberField(data.quantity, "quantity");
  if (quantity <= 0) throw new BadRequestException("quantity must be greater than zero");
  if (fromBranchId === toBranchId) throw new BadRequestException("Source and destination branches must differ");

  const source = await tx.inventory.findUnique({
    where: { branchId_ingredientId: { branchId: fromBranchId, ingredientId } },
  });
  if (!source) throw new BadRequestException("No inventory row exists for the source branch and ingredient");
  if (Number(source.quantity) < quantity) throw new BadRequestException("Insufficient source stock for this transfer");

  await tx.inventory.update({ where: { id: source.id }, data: { quantity: { decrement: quantity } } });
  await tx.inventory.upsert({
    where: { branchId_ingredientId: { branchId: toBranchId, ingredientId } },
    update: { quantity: { increment: quantity } },
    create: { branchId: toBranchId, ingredientId, quantity },
  });
  const reason = typeof data.reason === "string" ? data.reason : `Enterprise stock transfer ${record.branchId ?? ""}`;
  await writeAdjustment(tx, { branchId: fromBranchId, ingredientId, quantity: -quantity, reason, userId: actorId });
  await writeAdjustment(tx, { branchId: toBranchId, ingredientId, quantity, reason, userId: actorId });

  return {
    sideEffects: "SOURCE_DECREMENTED;DESTINATION_INCREMENTED;STOCK_ADJUSTMENTS_WRITTEN",
    marker: { kind: "stockTransfer", fromBranchId, toBranchId, ingredientId, quantity },
  };
}

async function applyStockCount(tx: Tx, data: Record<string, unknown>, record: { branchId: string | null }, actorId: string | null): Promise<SideEffectResult> {
  const branchId = identifierField(data.branchId ?? record.branchId, "branchId");
  const ingredientId = identifierField(data.ingredientId, "ingredientId");
  const countedQuantity = numberField(data.quantity, "quantity");
  if (countedQuantity < 0) throw new BadRequestException("quantity cannot be negative");
  const current = await tx.inventory.findUnique({
    where: { branchId_ingredientId: { branchId, ingredientId } },
  });
  const previousQuantity = current ? Number(current.quantity) : 0;
  await tx.inventory.upsert({
    where: { branchId_ingredientId: { branchId, ingredientId } },
    update: { quantity: countedQuantity },
    create: { branchId, ingredientId, quantity: countedQuantity },
  });
  const variance = countedQuantity - previousQuantity;
  if (variance !== 0) {
    await writeAdjustment(tx, {
      branchId,
      ingredientId,
      quantity: variance,
      reason: typeof data.reason === "string" ? data.reason : "Enterprise physical stock count variance",
      userId: actorId,
    });
  }
  return {
    sideEffects: variance === 0 ? "INVENTORY_SET;NO_VARIANCE" : "INVENTORY_SET;STOCK_ADJUSTMENT_WRITTEN",
    marker: { kind: "stockCount", branchId, ingredientId, previousQuantity, countedQuantity },
  };
}

async function applyCashMovement(tx: Tx, data: Record<string, unknown>, record: { branchId: string | null }, actorId: string | null): Promise<SideEffectResult> {
  const branchId = identifierField(data.branchId ?? record.branchId, "branchId");
  const delta = numberField(data.amount, "amount");
  if (delta === 0) throw new BadRequestException("amount must not be zero");
  const shift =
    (await tx.shift.findFirst({
      where: { branchId, status: "OPEN", userId: actorId ?? undefined },
      orderBy: { startTime: "desc" },
    })) ??
    (await tx.shift.findFirst({ where: { branchId, status: "OPEN" }, orderBy: { startTime: "desc" } }));

  let shiftId: string | null = null;
  if (shift) {
    const closing = shift.closingCash === null ? shift.openingCash : shift.closingCash;
    await tx.shift.update({ where: { id: shift.id }, data: { closingCash: Number(closing) + delta } });
    shiftId = shift.id;
  }
  return {
    sideEffects: shiftId ? "DRAWER_EVENT_RECORDED;SHIFT_CASH_UPDATED" : "DRAWER_EVENT_RECORDED;NO_OPEN_SHIFT",
    marker: {
      kind: "cash",
      branchId,
      delta,
      shiftId,
      direction: delta > 0 ? "CASH_IN" : "CASH_OUT",
    },
  };
}

/**
 * Applies real, transactional side effects. Every workflow without an explicit
 * handler is persisted as a record only and reports `NONE` — it never claims a
 * provider, device or external action occurred.
 */
export async function applyWorkflowSideEffects(
  tx: Tx,
  options: {
    descriptor: EnterpriseDescriptor;
    data: Record<string, unknown>;
    record: { id: string; branchId: string | null; payload: unknown };
    previousPayload?: unknown;
    actorId: string | null;
  },
): Promise<SideEffectResult> {
  const workflow = options.descriptor.workflow;
  if (!workflow) return { sideEffects: "NONE", marker: null };

  const previousMarker = asRecord(asRecord(options.previousPayload).__sideEffects) as unknown as SideEffectMarker | null;
  await reverseSideEffects(tx, previousMarker?.kind ? previousMarker : null, options.actorId);

  if (workflow === "stockTransfer") return applyStockTransfer(tx, options.data, options.record, options.actorId);
  if (workflow === "stockCount") return applyStockCount(tx, options.data, options.record, options.actorId);
  if (workflow === "cashMovement" || workflow === "cashRegister" || workflow === "cashDrawer") {
    return applyCashMovement(tx, options.data, options.record, options.actorId);
  }
  if (
    workflow === "expense" ||
    workflow === "supplierPayment" ||
    workflow === "creditNote" ||
    workflow === "dayClosing" ||
    workflow === "dailyClosing"
  ) {
    const amount = numberField(options.data.amount ?? asRecord(options.record.payload).amount, "amount");
    return {
      sideEffects: "FINANCE_RECORD_PERSISTED",
      marker: { kind: "finance", amount },
    };
  }
  return { sideEffects: "NONE", marker: null };
}
