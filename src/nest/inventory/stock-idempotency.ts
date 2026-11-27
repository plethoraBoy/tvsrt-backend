import { ConflictException } from "@nestjs/common";
import { createHash } from "crypto";
import { Prisma, type IdempotencyKey } from "@prisma/client";

/** Shared scope for every inventory operation; keys are namespaced by operation. */
export const STOCK_IDEMPOTENCY_SCOPE = "inventory.stock.v1";

export interface OperationClaim {
  replayed: boolean;
  response?: unknown;
}

export function stockKey(operation: string, branchId: string, sourceRef: string, suffix = ""): string {
  return `${operation}:${branchId}:${sourceRef}${suffix ? `:${suffix}` : ""}`;
}

/** Stable hash of the command payload so a key cannot be reused for a different operation. */
export function payloadHash(payload: unknown): string {
  const normalize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(normalize);
    if (value && typeof value === "object") {
      const candidate = value as { toFixed?: unknown; toString?: unknown };
      if (typeof candidate.toFixed === "function" && typeof candidate.toString === "function") {
        return String(candidate.toString());
      }
      return Object.keys(value as object)
        .sort()
        .reduce<Record<string, unknown>>((result, key) => {
          result[key] = normalize((value as Record<string, unknown>)[key]);
          return result;
        }, {});
    }
    return value;
  };
  return createHash("sha256").update(JSON.stringify(normalize(payload))).digest("hex");
}

function storedResult(record: IdempotencyKey): unknown {
  if (!record.response) return undefined;
  try {
    const response = JSON.parse(record.response) as unknown;
    if (response && typeof response === "object" && !Array.isArray(response)) {
      return { ...(response as Record<string, unknown>), replayed: true };
    }
    return response;
  } catch {
    throw new ConflictException("Inventory operation has an unreadable idempotency record");
  }
}

/**
 * Atomically claim an operation using the existing unique (scope,key) constraint.
 * A pre-read keeps PostgreSQL transactions usable after a duplicate insert attempt;
 * the unique index is still the final concurrency authority.
 */
export async function claimStockOperation(
  tx: Prisma.TransactionClient,
  key: string,
  payload: unknown,
  scope = STOCK_IDEMPOTENCY_SCOPE
): Promise<OperationClaim> {
  const hash = payloadHash(payload);
  const where = { scope_key: { scope, key } };
  const existing = await tx.idempotencyKey.findUnique({ where });
  if (existing) {
    if (existing.requestHash !== hash) {
      throw new ConflictException("This stock operation reference was already used with different details");
    }
    if (existing.status === "COMPLETED") {
      return { replayed: true, response: storedResult(existing) };
    }
    throw new ConflictException("This stock operation reference is already in progress");
  }
  try {
    await tx.idempotencyKey.create({
      data: {
        scope,
        key,
        requestHash: hash,
        status: "PENDING",
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictException("Duplicate stock movement: operation reference was already processed");
    }
    throw error;
  }
  return { replayed: false };
}

export async function completeStockOperation(
  tx: Prisma.TransactionClient,
  key: string,
  response: unknown,
  resourceId?: string,
  scope = STOCK_IDEMPOTENCY_SCOPE
): Promise<void> {
  const replacer = (_key: string, value: unknown): unknown => {
    const candidate = value as { toFixed?: unknown; toString?: unknown } | null;
    if (candidate && typeof candidate.toFixed === "function" && typeof candidate.toString === "function") {
      return String(candidate.toString());
    }
    return value;
  };
  await tx.idempotencyKey.update({
    where: { scope_key: { scope, key } },
    data: {
      status: "COMPLETED",
      response: JSON.stringify(response, replacer),
      resourceId: resourceId ?? null,
    },
  });
}
