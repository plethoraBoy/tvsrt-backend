import { Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { safeJsonStringify } from "../common/sensitive-data";
import { PrismaService } from "../prisma/prisma.service";

export interface AuditContext {
  userId?: string | null;
  /** Branch the action was performed against. Callers should pass this when available. */
  branchId?: string | null;
  /** Stable business transaction reference (order, payment, request or idempotency key). */
  transactionRef?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value;
  }
  return null;
}

@Injectable()
export class AuditService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async record(
    action: string,
    entity: string,
    entityId: string | null,
    details: unknown,
    context: AuditContext = {},
    changes?: { before?: unknown; after?: unknown }
  ): Promise<void> {
    // Many existing call sites already place these in `details`; promote them
    // to first-class columns without requiring changes to those controllers.
    const meta = asRecord(details);
    const data: Prisma.AuditLogUncheckedCreateInput = {
      userId: context.userId ?? null,
      branchId: firstString(context.branchId, meta.branchId),
      transactionRef: firstString(
        context.transactionRef,
        meta.transactionRef,
        meta.orderId,
        meta.paymentId,
        meta.idempotencyKey,
        meta.requestId
      ),
      action,
      entity,
      entityId,
      details: details === undefined ? null : safeJsonStringify(details),
      before: changes?.before === undefined ? null : safeJsonStringify(changes.before),
      after: changes?.after === undefined ? null : safeJsonStringify(changes.after),
      ip: context.ip ?? null,
      userAgent: context.userAgent ?? null,
    };
    await this.prisma.auditLog.create({ data });
  }
}
