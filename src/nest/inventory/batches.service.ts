import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, type BatchUsage, type IngredientBatch } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  BATCH_COST_PLACES,
  daysBetweenDates,
  decimalString,
  parseBatchCost,
  parseBatchDate,
  parseBatchQuantity,
  utcDayStart,
} from "./batch-values";
import {
  parseBooleanQuery,
  parseCreateBatchBody,
  parseExpiryDays,
  parseRecordUsageBody,
  type CreateIngredientBatchInput,
} from "./batches.schemas";
import type {
  BatchUsageRecord,
  BatchUsageResult,
  ExpiringBatchRecord,
  ExpiryStatus,
  IngredientBatchRecord,
} from "./batches.types";

const BATCH_INCLUDE = {
  branch: { select: { id: true, name: true } },
  ingredient: { select: { id: true, name: true, unit: true } },
  supplier: { select: { id: true, name: true } },
  purchaseOrder: { select: { id: true, status: true, branchId: true, supplierId: true } },
  purchaseOrderItem: { select: { id: true, ingredientId: true } },
} as const;

type BatchWithRelations = Prisma.IngredientBatchGetPayload<{ include: typeof BATCH_INCLUDE }>;

interface ListBatchesQuery {
  branchId?: string;
  ingredientId?: string;
  includeConsumed?: boolean | string;
}

interface ExpiringBatchesQuery {
  branchId?: string;
  days?: number | string;
  includeExpired?: boolean | string;
}

function optionalIdentifier(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function toRecord(batch: BatchWithRelations): IngredientBatchRecord {
  return {
    id: batch.id,
    batchCode: batch.batchCode,
    branchId: batch.branchId,
    branch: batch.branch ? { id: batch.branch.id, name: batch.branch.name } : null,
    ingredientId: batch.ingredientId,
    ingredient: {
      id: batch.ingredient.id,
      name: batch.ingredient.name,
      unit: batch.ingredient.unit,
    },
    quantity: decimalString(batch.quantity),
    expiryDate: batch.expiryDate.toISOString(),
    supplierId: batch.supplierId,
    supplier: batch.supplier ? { id: batch.supplier.id, name: batch.supplier.name } : null,
    purchaseOrderId: batch.purchaseOrderId,
    purchaseOrder: batch.purchaseOrder
      ? { id: batch.purchaseOrder.id, status: batch.purchaseOrder.status }
      : null,
    purchaseOrderItemId: batch.purchaseOrderItemId,
    purchaseOrderItem: batch.purchaseOrderItem
      ? { id: batch.purchaseOrderItem.id, ingredientId: batch.purchaseOrderItem.ingredientId }
      : null,
    unitCost: batch.unitCost === null ? null : decimalString(batch.unitCost, BATCH_COST_PLACES),
    receivedAt: batch.receivedAt ? batch.receivedAt.toISOString() : null,
    notes: batch.notes,
    createdAt: batch.createdAt.toISOString(),
    updatedAt: batch.updatedAt.toISOString(),
  };
}

function toUsageRecord(usage: BatchUsage): BatchUsageRecord {
  const usageType =
    usage.usageType === "WASTAGE" || usage.usageType === "SPOILAGE" ? usage.usageType : "USAGE";
  return {
    id: usage.id,
    batchId: usage.batchId,
    quantity: decimalString(usage.quantity),
    usageType,
    reason: usage.reason,
    userId: usage.userId,
    createdAt: usage.createdAt.toISOString(),
  };
}

function expiryStatus(daysUntilExpiry: number): ExpiryStatus {
  if (daysUntilExpiry < 0) return "expired";
  if (daysUntilExpiry === 0) return "today";
  return "soon";
}

/**
 * Batch tracking is deliberately separate from aggregate Inventory writes.
 * Order creation and cancellation keep using src/lib/stock.ts unchanged.
 */
@Injectable()
export class IngredientBatchesService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async create(body: unknown): Promise<IngredientBatchRecord> {
    const input: CreateIngredientBatchInput = parseCreateBatchBody(body);
    const branchId = input.branchId.trim();
    const ingredientId = input.ingredientId.trim();
    const batchCode = input.batchCode.trim();
    const expiryDate = parseBatchDate(input.expiryDate, "expiryDate");
    const quantity = decimalString(parseBatchQuantity(input.quantity));
    const unitCost = parseBatchCost(input.unitCost);
    const receivedAt = input.receivedAt ? new Date(input.receivedAt) : null;
    const notes = input.notes?.trim() || null;

    const [branch, ingredient] = await Promise.all([
      this.prisma.branch.findUnique({ where: { id: branchId }, select: { id: true } }),
      this.prisma.ingredient.findUnique({ where: { id: ingredientId }, select: { id: true } }),
    ]);
    if (!branch) throw new BadRequestException("Branch not found");
    if (!ingredient) throw new BadRequestException("Ingredient not found");

    let purchaseOrderItemId: string | null = null;
    let purchaseOrderId: string | null = null;
    const requestedItemId = optionalIdentifier(input.purchaseOrderItemId);
    const requestedOrderId = optionalIdentifier(input.purchaseOrderId);

    if (requestedItemId) {
      const item = await this.prisma.purchaseOrderItem.findUnique({
        where: { id: requestedItemId },
        select: { id: true, purchaseOrderId: true, ingredientId: true },
      });
      if (!item) throw new BadRequestException("Purchase order item not found");
      if (item.ingredientId !== ingredientId) {
        throw new BadRequestException("Purchase order item belongs to a different ingredient");
      }
      if (requestedOrderId && requestedOrderId !== item.purchaseOrderId) {
        throw new BadRequestException("Purchase order and item do not match");
      }
      purchaseOrderItemId = item.id;
      purchaseOrderId = item.purchaseOrderId;
    } else if (requestedOrderId) {
      purchaseOrderId = requestedOrderId;
    }

    let supplierId = optionalIdentifier(input.supplierId) ?? null;
    if (purchaseOrderId) {
      const order = await this.prisma.purchaseOrder.findUnique({
        where: { id: purchaseOrderId },
        select: { id: true, branchId: true, supplierId: true },
      });
      if (!order) throw new BadRequestException("Purchase order not found");
      if (order.branchId !== branchId) {
        throw new BadRequestException("Purchase order belongs to a different branch");
      }
      if (supplierId && supplierId !== order.supplierId) {
        throw new BadRequestException("Supplier does not match the purchase order");
      }
      supplierId = supplierId ?? order.supplierId;
    }
    if (supplierId) {
      const supplier = await this.prisma.supplier.findUnique({
        where: { id: supplierId },
        select: { id: true },
      });
      if (!supplier) throw new BadRequestException("Supplier not found");
    }

    const duplicate = await this.prisma.ingredientBatch.findUnique({
      where: { branchId_ingredientId_batchCode: { branchId, ingredientId, batchCode } },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictException("Batch code already exists for this ingredient and branch");
    }

    try {
      const created: IngredientBatch = await this.prisma.ingredientBatch.create({
        data: {
          batchCode,
          branchId,
          ingredientId,
          quantity,
          expiryDate,
          supplierId,
          purchaseOrderId,
          purchaseOrderItemId,
          unitCost: unitCost === null ? null : decimalString(unitCost, BATCH_COST_PLACES),
          receivedAt,
          notes,
        },
      });

      const withRelations = await this.prisma.ingredientBatch.findUniqueOrThrow({
        where: { id: created.id },
        include: BATCH_INCLUDE,
      });
      return toRecord(withRelations);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Batch code already exists for this ingredient and branch");
      }
      throw error;
    }
  }

  async list(query: ListBatchesQuery = {}): Promise<IngredientBatchRecord[]> {
    const branchId = optionalIdentifier(query.branchId);
    const ingredientId = optionalIdentifier(query.ingredientId);
    const includeConsumed = parseBooleanQuery(query.includeConsumed, true);
    const where: Prisma.IngredientBatchWhereInput = {
      ...(branchId ? { branchId } : {}),
      ...(ingredientId ? { ingredientId } : {}),
      ...(includeConsumed ? {} : { quantity: { gt: 0 } }),
    };

    const rows = await this.prisma.ingredientBatch.findMany({
      where,
      include: BATCH_INCLUDE,
      orderBy: [{ expiryDate: "asc" }, { batchCode: "asc" }],
      take: 500,
    });
    return rows.map(toRecord);
  }

  async expiring(
    query: ExpiringBatchesQuery = {},
    now: Date = new Date(),
  ): Promise<ExpiringBatchRecord[]> {
    const branchId = optionalIdentifier(query.branchId);
    const days = parseExpiryDays(query.days);
    const includeExpired = parseBooleanQuery(query.includeExpired, false);
    const expiryDate: Prisma.DateTimeFilter = {
      lte: new Date(utcDayStart(now).getTime() + days * 86_400_000),
    };
    if (!includeExpired) expiryDate.gte = utcDayStart(now);

    const rows = await this.prisma.ingredientBatch.findMany({
      where: {
        quantity: { gt: 0 },
        expiryDate,
        ...(branchId ? { branchId } : {}),
      },
      include: BATCH_INCLUDE,
      orderBy: [{ expiryDate: "asc" }, { batchCode: "asc" }],
      take: 500,
    });

    return rows.map((row) => {
      const daysUntilExpiry = daysBetweenDates(now, row.expiryDate);
      return {
        ...toRecord(row),
        daysUntilExpiry,
        expiryStatus: expiryStatus(daysUntilExpiry),
      };
    });
  }

  async recordUsage(batchId: string, body: unknown, userId?: string): Promise<BatchUsageResult> {
    const input = parseRecordUsageBody(body);
    const quantity = decimalString(parseBatchQuantity(input.quantity, "usage quantity"));
    const existing = await this.prisma.ingredientBatch.findUnique({
      where: { id: batchId },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException("Ingredient batch not found");

    const result = await this.prisma.$transaction(async (tx) => {
      const reduced = await tx.ingredientBatch.updateMany({
        where: { id: batchId, quantity: { gte: quantity } },
        data: { quantity: { decrement: quantity } },
      });
      if (reduced.count !== 1) {
        throw new BadRequestException("Usage quantity exceeds the remaining batch quantity");
      }

      const usage = await tx.batchUsage.create({
        data: {
          batchId,
          quantity,
          usageType: input.usageType,
          reason: input.reason?.trim() || null,
          // Usage actors always come from the authenticated request, never the body.
          userId: userId ?? null,
        },
      });
      const updated = await tx.ingredientBatch.findUniqueOrThrow({
        where: { id: batchId },
        include: BATCH_INCLUDE,
      });
      return { updated, usage };
    });

    return { batch: toRecord(result.updated), usage: toUsageRecord(result.usage) };
  }

  async usageHistory(batchId: string): Promise<BatchUsageRecord[]> {
    const rows = await this.prisma.batchUsage.findMany({
      where: { batchId },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return rows.map(toUsageRecord);
  }
}
