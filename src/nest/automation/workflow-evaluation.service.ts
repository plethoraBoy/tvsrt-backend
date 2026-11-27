import { Inject, Injectable } from "@nestjs/common";
import { parseJsonValue } from "../common/json-value";
import { PrismaService } from "../prisma/prisma.service";
import { ruleConditionsSchema } from "./automation.schemas";

export interface EvaluationResult {
  matched: number;
  details: unknown[];
}

interface EvaluableRule {
  branchId: string;
  trigger: string;
  conditions: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const OPEN_TICKET_STATUSES = ["NEW", "ACCEPTED", "PREPARING"] as const;

/**
 * Reads only persisted operational rows. Every detail item carries the source
 * record id so a run can be reconciled against real data; nothing is invented.
 */
@Injectable()
export class WorkflowEvaluationService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async evaluate(rule: EvaluableRule, now: Date = new Date()): Promise<EvaluationResult> {
    const parsed = ruleConditionsSchema.safeParse(parseJsonValue(rule.conditions));
    const conditions = parsed.success ? parsed.data : {};

    switch (rule.trigger) {
      case "LOW_STOCK":
        return this.lowStock(rule.branchId, conditions);
      case "EXPIRY_SOON":
        return this.expirySoon(rule.branchId, conditions, now);
      case "KITCHEN_DELAY":
        return this.kitchenDelay(rule.branchId, conditions, now);
      case "DRAFT_SYNC":
        return this.draftSync(rule.branchId, conditions, now);
      default:
        throw new Error(`Unsupported workflow trigger: ${rule.trigger}`);
    }
  }

  private async lowStock(
    branchId: string,
    conditions: { threshold?: number; ingredientId?: string }
  ): Promise<EvaluationResult> {
    const rows = await this.prisma.inventory.findMany({
      where: { branchId, ...(conditions.ingredientId ? { ingredientId: conditions.ingredientId } : {}) },
      include: { ingredient: true },
      orderBy: { updatedAt: "desc" },
    });
    const details = rows
      .map((row) => {
        const reorderPoint = Number(row.ingredient.reorderPoint);
        const threshold = conditions.threshold ?? reorderPoint;
        const quantity = Number(row.quantity);
        if (quantity > threshold) return null;
        return {
          type: "LOW_STOCK",
          inventoryId: row.id,
          ingredientId: row.ingredientId,
          ingredientName: row.ingredient.name,
          quantity,
          unit: row.ingredient.unit,
          threshold,
          source: "Inventory.reorderPoint",
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
    return { matched: details.length, details };
  }

  private async expirySoon(
    branchId: string,
    conditions: { days?: number; ingredientId?: string },
    now: Date
  ): Promise<EvaluationResult> {
    const days = conditions.days ?? 7;
    const cutoff = new Date(now.getTime() + days * DAY_MS);
    const rows = await this.prisma.ingredientBatch.findMany({
      where: {
        branchId,
        expiryDate: { lte: cutoff },
        quantity: { gt: 0 },
        ...(conditions.ingredientId ? { ingredientId: conditions.ingredientId } : {}),
      },
      include: { ingredient: true },
      orderBy: { expiryDate: "asc" },
    });
    const details = rows.map((batch) => ({
      type: "EXPIRY_SOON",
      batchId: batch.id,
      batchCode: batch.batchCode,
      ingredientId: batch.ingredientId,
      ingredientName: batch.ingredient.name,
      quantity: Number(batch.quantity),
      expiryDate: batch.expiryDate.toISOString(),
      withinDays: days,
      source: "IngredientBatch.expiryDate",
    }));
    return { matched: details.length, details };
  }

  private async kitchenDelay(
    branchId: string,
    conditions: { minutes?: number; status?: string },
    now: Date
  ): Promise<EvaluationResult> {
    const minutes = conditions.minutes ?? 30;
    const cutoff = new Date(now.getTime() - minutes * 60 * 1000);
    const requestedStatus = conditions.status;
    const status = requestedStatus && OPEN_TICKET_STATUSES.includes(requestedStatus as (typeof OPEN_TICKET_STATUSES)[number])
      ? requestedStatus
      : { in: [...OPEN_TICKET_STATUSES] };
    const rows = await this.prisma.kitchenTicket.findMany({
      where: {
        status,
        createdAt: { lte: cutoff },
        order: { branchId, deletedAt: null },
      },
      include: { order: true },
      orderBy: { createdAt: "asc" },
    });
    const details = rows.map((ticket) => ({
      type: "KITCHEN_DELAY",
      ticketId: ticket.id,
      orderId: ticket.orderId,
      orderNumber: ticket.order.orderNumber,
      station: ticket.station,
      status: ticket.status,
      createdAt: ticket.createdAt.toISOString(),
      ageMinutes: Math.max(0, Math.floor((now.getTime() - ticket.createdAt.getTime()) / 60000)),
      source: "KitchenTicket.createdAt",
    }));
    return { matched: details.length, details };
  }

  private async draftSync(
    branchId: string,
    conditions: { hours?: number },
    now: Date
  ): Promise<EvaluationResult> {
    // A draft has no explicit "synced" flag; staleness is derived from the
    // persisted updatedAt timestamp, never from a client-supplied value.
    const hours = conditions.hours ?? 24;
    const cutoff = new Date(now.getTime() - hours * 60 * 60 * 1000);
    const rows = await this.prisma.posDraft.findMany({
      where: { branchId, updatedAt: { lte: cutoff } },
      orderBy: { updatedAt: "asc" },
    });
    const details = rows.map((draft) => ({
      type: "DRAFT_SYNC",
      draftId: draft.id,
      key: draft.key,
      userId: draft.userId,
      updatedAt: draft.updatedAt.toISOString(),
      ageHours: Math.max(0, Math.floor((now.getTime() - draft.updatedAt.getTime()) / (60 * 60 * 1000))),
      source: "PosDraft.updatedAt",
    }));
    return { matched: details.length, details };
  }
}
