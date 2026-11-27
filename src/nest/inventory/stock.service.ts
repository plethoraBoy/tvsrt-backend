import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, type Inventory } from "@prisma/client";
import { randomUUID } from "crypto";
import { calculateGst, D } from "../common/money";
import { PrismaService } from "../prisma/prisma.service";
import {
  claimStockOperation,
  completeStockOperation,
  stockKey,
  STOCK_IDEMPOTENCY_SCOPE,
} from "./stock-idempotency";
import {
  parseAdjustStock,
  parseAllowNegative,
  parseCustomerReturn,
  parseMovementQuery,
  parsePurchaseOrderApprove,
  parsePurchaseOrderCreate,
  parseReceivePurchaseOrder,
  parseReconcileStock,
  parseReservation,
  parseSaleDeduction,
  parseSetStock,
  parseSupplierDocument,
  parseSupplierReturn,
  parseTransferStock,
} from "./stock.schemas";
import {
  moneyString,
  parseSignedStockQuantity,
  parseStockMoney,
  parseStockQuantity,
  parseTaxRate,
  quantityString,
  requiredIdentifier,
} from "./stock-values";

const ALLOW_NEGATIVE_KEY = "inventory.allowNegativeStock.v1";
const TAX_PREFIX = "inventory.purchaseTax.v1:";
const INVOICE_PREFIX = "inventory.supplierInvoice.v1:";
const PAYMENT_PREFIX = "inventory.supplierPayment.v1:";

export interface StockLineInput {
  ingredientId: string;
  quantity: string | number | Prisma.Decimal;
}

export interface StockCommandContext {
  actorId?: string | null;
  idempotencyKey?: string;
}

export interface StockOperationResult {
  replayed: boolean;
  branchId: string;
  movements: Array<{
    id: string;
    ingredientId: string;
    type: string;
    quantity: string;
    reason: string | null;
  }>;
  inventory: Array<{ ingredientId: string; quantity: string }>;
}

export interface SaleDeductionResult extends StockOperationResult {
  orderId: string;
  deductions: Array<{ ingredientId: string; quantity: string; remaining: string }>;
}

/** Stable contract consumed by E2. All quantities are exact decimal strings. */
export interface SaleDeductionCommand extends StockCommandContext {
  branchId: string;
  orderId: string;
  lines: StockLineInput[];
  reason?: string;
}

export interface CustomerReturnCommand extends StockCommandContext {
  branchId: string;
  orderId: string;
  lines: StockLineInput[];
  reason?: string;
}

export interface SupplierDocumentRecord {
  kind: "INVOICE" | "PAYMENT";
  supplierId: string;
  reference: string;
  amount: string;
  purchaseOrderId: string | null;
  subtotal: string | null;
  tax: string | null;
  createdAt: string;
  actorId: string | null;
}

function parseSetting<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** Legacy callers may omit sourceRef; keep writes replay-scoped when a key is present. */
function legacySourceRef(prefix: string, sourceRef: string | undefined, idempotencyKey?: string): string {
  return sourceRef ?? idempotencyKey ?? `${prefix}-${randomUUID()}`;
}

/** Exact decimal arithmetic for all inventory writes; no floats in persisted quantities. */
@Injectable()
export class InventoryStockService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Exposed so a branch-bound controller can resolve the same actor context as JWT guards. */
  static canonicalLines(lines: StockLineInput[]): StockLineInput[] {
    return lines
      .map((line) => ({
        ingredientId: requiredIdentifier(line.ingredientId, "ingredientId"),
        quantity: quantityString(parseStockQuantity(line.quantity as string | number, "quantity")),
      }))
      .sort((a, b) => a.ingredientId.localeCompare(b.ingredientId));
  }

  private async run<T>(
    handler: (tx: Prisma.TransactionClient) => Promise<T>,
    tx?: Prisma.TransactionClient
  ): Promise<T> {
    if (tx) return handler(tx);
    return this.prisma.$transaction(handler, { timeout: 15_000 });
  }

  private async assertBranch(tx: Prisma.TransactionClient, branchId: string): Promise<void> {
    const branch = await tx.branch.findUnique({ where: { id: branchId }, select: { id: true } });
    if (!branch) throw new BadRequestException("Branch not found");
  }

  private async assertIngredients(tx: Prisma.TransactionClient, ids: string[]): Promise<void> {
    if (!ids.length) return;
    const found = await tx.ingredient.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true },
    });
    if (found.length !== new Set(ids).size) throw new BadRequestException("Ingredient not found");
  }

  /** POS orders live outside E3 ownership, but their branch must match stock commands. */
  private async assertOrderBranch(
    tx: Prisma.TransactionClient,
    orderId: string,
    branchId: string
  ): Promise<void> {
    const order = await tx.order.findUnique({ where: { id: orderId }, select: { branchId: true } });
    if (!order) throw new NotFoundException("Order not found");
    if (order.branchId !== branchId) throw new BadRequestException("Order does not belong to this branch");
  }

  private async allowNegative(tx: Prisma.TransactionClient): Promise<boolean> {
    const row = await tx.setting.findUnique({ where: { key: ALLOW_NEGATIVE_KEY } });
    const parsed = parseSetting<{ allowNegative?: unknown }>(row?.value ?? null);
    return parsed?.allowNegative === true;
  }

  async getConfig() {
    return { allowNegativeStock: await this.allowNegative(this.prisma) };
  }

  async setConfig(input: unknown, actorId?: string | null) {
    const parsed = parseAllowNegative(input);
    await this.prisma.setting.upsert({
      where: { key: ALLOW_NEGATIVE_KEY },
      create: {
        key: ALLOW_NEGATIVE_KEY,
        value: JSON.stringify({ allowNegative: parsed.allowNegative, reason: parsed.reason, actorId: actorId ?? null }),
      },
      update: {
        value: JSON.stringify({ allowNegative: parsed.allowNegative, reason: parsed.reason, actorId: actorId ?? null }),
      },
    });
    return this.getConfig();
  }

  /** Apply a signed delta with an atomic conditional update for decrements. */
  private async applyDelta(
    tx: Prisma.TransactionClient,
    branchId: string,
    ingredientId: string,
    delta: ReturnType<typeof parseSignedStockQuantity>,
    allowNegative: boolean
  ): Promise<Inventory> {
    const quantity = quantityString(delta);
    if (delta.isNegative()) {
      const decrement = quantityString(delta.abs());
      if (allowNegative) {
        const changed = await tx.inventory.updateMany({
          where: { branchId, ingredientId },
          data: { quantity: { decrement } },
        });
        if (changed.count === 0) {
          await tx.inventory.create({ data: { branchId, ingredientId, quantity } });
        }
      } else {
        const changed = await tx.inventory.updateMany({
          where: { branchId, ingredientId, quantity: { gte: decrement } },
          data: { quantity: { decrement } },
        });
        if (changed.count !== 1) {
          throw new BadRequestException(`Insufficient stock for ingredient ${ingredientId}`);
        }
      }
    } else {
      await tx.inventory.upsert({
        where: { branchId_ingredientId: { branchId, ingredientId } },
        update: { quantity: { increment: quantity } },
        create: { branchId, ingredientId, quantity },
      });
    }
    return tx.inventory.findUniqueOrThrow({ where: { branchId_ingredientId: { branchId, ingredientId } } });
  }

  private async recordAdjustment(
    tx: Prisma.TransactionClient,
    input: {
      branchId: string;
      ingredientId: string;
      quantity: string;
      type: string;
      reason: string | null;
      actorId?: string | null;
    }
  ): Promise<StockOperationResult["movements"][number]> {
    const row = await tx.stockAdjustment.create({
      data: {
        branchId: input.branchId,
        ingredientId: input.ingredientId,
        quantity: input.quantity,
        type: input.type,
        reason: input.reason,
        // Actor always comes from the authenticated request, never the request body.
        userId: input.actorId ?? null,
      },
      select: { id: true, ingredientId: true, type: true, quantity: true, reason: true },
    });
    return { ...row, quantity: quantityString(row.quantity) };
  }

  private finalize(
    replayed: boolean,
    branchId: string,
    movements: StockOperationResult["movements"],
    inventory: Inventory[]
  ): StockOperationResult {
    return {
      replayed,
      branchId,
      movements,
      inventory: inventory.map((row) => ({ ingredientId: row.ingredientId, quantity: quantityString(row.quantity) })),
    };
  }

  /** Manual/administrative inventory change. Every movement is ledgered and idempotent. */
  async adjustStock(input: unknown, tx?: Prisma.TransactionClient): Promise<StockOperationResult> {
    const parsed = parseAdjustStock(input);
    const branchId = requiredIdentifier(parsed.branchId, "branchId");
    const sourceRef = legacySourceRef("adjust", parsed.sourceRef, parsed.idempotencyKey);
    const delta = parseSignedStockQuantity(parsed.quantity);
    const reason =
      parsed.reason?.trim() ??
      (["ADJUSTMENT", "OPENING_STOCK", "RECONCILIATION", "DAMAGE", "SPOILAGE", "WASTAGE"].includes(
        parsed.type,
      )
        ? ""
        : `${parsed.type}:${sourceRef}`);
    if (!reason) throw new BadRequestException("A reason is required for manual stock changes");
    const key = parsed.idempotencyKey ?? stockKey("adjust", branchId, sourceRef);
    const payload = {
      branchId,
      ingredientId: parsed.ingredientId,
      quantity: quantityString(delta),
      type: parsed.type,
      reason,
      sourceRef,
    };

    return this.run(async (inner) => {
      const claim = await claimStockOperation(inner, key, payload);
      if (claim.replayed) return claim.response as StockOperationResult;
      await this.assertBranch(inner, branchId);
      await this.assertIngredients(inner, [parsed.ingredientId]);
      if (parsed.type === "OPENING_STOCK") {
        if (delta.isNegative()) throw new BadRequestException("Opening stock cannot be negative");
        const existing = await inner.inventory.findUnique({
          where: { branchId_ingredientId: { branchId, ingredientId: parsed.ingredientId } },
          select: { id: true },
        });
        if (existing) throw new ConflictException("Opening stock already recorded for this ingredient and branch");
      }
      const inventoryRow = await this.applyDelta(
        inner,
        branchId,
        parsed.ingredientId,
        delta,
        await this.allowNegative(inner)
      );
      const movement = await this.recordAdjustment(inner, {
        branchId,
        ingredientId: parsed.ingredientId,
        quantity: quantityString(delta),
        type: parsed.type,
        reason,
        actorId: parsed.actorId,
      });
      const result = this.finalize(false, branchId, [movement], [inventoryRow]);
      await completeStockOperation(inner, key, result, movement.id);
      return result;
    }, tx);
  }

  /** Absolute stock correction expressed as one audited delta. */
  async setStock(input: unknown, tx?: Prisma.TransactionClient): Promise<StockOperationResult> {
    const parsed = parseSetStock(input);
    const target = parseStockQuantity(parsed.quantity, "target quantity");
    const sourceRef = legacySourceRef("set", parsed.sourceRef, parsed.idempotencyKey);
    const reason = parsed.reason?.trim() || `Legacy set stock (${sourceRef})`;
    const key = parsed.idempotencyKey ?? stockKey("set", parsed.branchId, sourceRef);
    const payload = {
      branchId: parsed.branchId,
      ingredientId: parsed.ingredientId,
      quantity: quantityString(target),
      reason,
      sourceRef,
    };

    return this.run(async (inner) => {
      const claim = await claimStockOperation(inner, key, payload);
      if (claim.replayed) return claim.response as StockOperationResult;
      await this.assertBranch(inner, parsed.branchId);
      await this.assertIngredients(inner, [parsed.ingredientId]);
      const current = await inner.inventory.findUnique({
        where: {
          branchId_ingredientId: { branchId: parsed.branchId, ingredientId: parsed.ingredientId },
        },
      });
      const delta = target.minus(current ? D(current.quantity) : D(0));
      let movements: StockOperationResult["movements"] = [];
      let inventory: Inventory[] = current ? [current] : [];
      if (!delta.isZero()) {
        const row = await this.applyDelta(
          inner,
          parsed.branchId,
          parsed.ingredientId,
          parseSignedStockQuantity(quantityString(delta)),
          await this.allowNegative(inner)
        );
        movements = [
          await this.recordAdjustment(inner, {
            branchId: parsed.branchId,
            ingredientId: parsed.ingredientId,
            quantity: quantityString(delta),
            type: "RECONCILIATION",
            reason: `${reason} (${sourceRef})`,
            actorId: parsed.actorId,
          }),
        ];
        inventory = [row];
      }
      const result = this.finalize(false, parsed.branchId, movements, inventory);
      await completeStockOperation(inner, key, result, sourceRef);
      return result;
    }, tx);
  }

  /**
   * E2 boundary: call with the order transaction client so order rows and stock
   * deduction commit or roll back together. Replay with the same orderId is a
   * no-op and returns the first result.
   */
  async deductStockForSale(command: SaleDeductionCommand, tx?: Prisma.TransactionClient): Promise<SaleDeductionResult> {
    const parsed = parseSaleDeduction(command);
    const lines = InventoryStockService.canonicalLines(parsed.lines);
    const key =
      parsed.idempotencyKey ?? stockKey("sale", parsed.branchId, parsed.orderId);
    const payload = { branchId: parsed.branchId, orderId: parsed.orderId, lines, reason: parsed.reason ?? null };

    return this.run(async (inner) => {
      const claim = await claimStockOperation(inner, key, payload);
      if (claim.replayed) return claim.response as SaleDeductionResult;
      await this.assertBranch(inner, parsed.branchId);
      await this.assertOrderBranch(inner, parsed.orderId, parsed.branchId);
      await this.assertIngredients(inner, lines.map((line) => line.ingredientId));
      const allowNegative = await this.allowNegative(inner);
      const movements: StockOperationResult["movements"] = [];
      const inventory: Inventory[] = [];
      const deductions: SaleDeductionResult["deductions"] = [];
      for (const line of lines) {
        const delta = parseSignedStockQuantity(`-${line.quantity as string}`, "deduction quantity");
        const remainingRow = await this.applyDelta(
          inner,
          parsed.branchId,
          line.ingredientId,
          delta,
          allowNegative
        );
        movements.push(
          await this.recordAdjustment(inner, {
            branchId: parsed.branchId,
            ingredientId: line.ingredientId,
            quantity: quantityString(delta),
            type: "SALE_DEDUCTION",
            reason: `SALE:${parsed.orderId}`,
            actorId: command.actorId,
          })
        );
        inventory.push(remainingRow);
        deductions.push({
          ingredientId: line.ingredientId,
          quantity: line.quantity as string,
          remaining: quantityString(remainingRow.quantity),
        });
      }
      const result: SaleDeductionResult = {
        ...this.finalize(false, parsed.branchId, movements, inventory),
        orderId: parsed.orderId,
        deductions,
      };
      await completeStockOperation(inner, key, result, parsed.orderId);
      return result;
    }, tx);
  }

  /** Customer refunds/cancellations restore stock once per order. */
  async returnCustomerStock(command: CustomerReturnCommand, tx?: Prisma.TransactionClient): Promise<StockOperationResult> {
    const parsed = parseCustomerReturn(command);
    const lines = InventoryStockService.canonicalLines(parsed.lines);
    const key = parsed.idempotencyKey ?? stockKey("customer-return", parsed.branchId, parsed.orderId);
    const payload = { branchId: parsed.branchId, orderId: parsed.orderId, lines, reason: parsed.reason ?? null };

    return this.run(async (inner) => {
      const claim = await claimStockOperation(inner, key, payload);
      if (claim.replayed) return claim.response as StockOperationResult;
      await this.assertBranch(inner, parsed.branchId);
      await this.assertOrderBranch(inner, parsed.orderId, parsed.branchId);
      await this.assertIngredients(inner, lines.map((line) => line.ingredientId));

      // The legacy POS reversal uses a unique Setting key and an older
      // StockAdjustment marker. Honour either so a refund cannot credit stock twice.
      const legacyClaim = await inner.setting.findUnique({
        where: { key: `stock.reversal.v1:${parsed.orderId}` },
        select: { key: true },
      });
      const legacyMarker = await inner.stockAdjustment.findFirst({
        where: { reason: `ORDER_REVERSAL:${parsed.orderId}` },
        select: { id: true },
      });
      if (legacyClaim || legacyMarker) {
        const skipped = this.finalize(true, parsed.branchId, [], []);
        await completeStockOperation(inner, key, skipped, parsed.orderId);
        return skipped;
      }

      const movements: StockOperationResult["movements"] = [];
      const inventory: Inventory[] = [];
      for (const line of lines) {
        const delta = parseSignedStockQuantity(line.quantity as string | number, "return quantity");
        const row = await this.applyDelta(inner, parsed.branchId, line.ingredientId, delta, false);
        inventory.push(row);
        movements.push(
          await this.recordAdjustment(inner, {
            branchId: parsed.branchId,
            ingredientId: line.ingredientId,
            quantity: quantityString(delta),
            type: "CUSTOMER_RETURN",
            reason: parsed.reason ?? `CUSTOMER_RETURN:${parsed.orderId}`,
            actorId: command.actorId,
          })
        );
      }
      const result = this.finalize(false, parsed.branchId, movements, inventory);
      await completeStockOperation(inner, key, result, parsed.orderId);
      return result;
    }, tx);
  }

  /** A reservation is an atomic, ledgered hold; commit only closes the claim. */
  async reserveStock(input: unknown, tx?: Prisma.TransactionClient): Promise<StockOperationResult> {
    const parsed = parseReservation(input);
    const lines = InventoryStockService.canonicalLines(parsed.lines);
    const key = parsed.idempotencyKey ?? stockKey("reserve", parsed.branchId, parsed.sourceRef);
    const payload = { branchId: parsed.branchId, lines, reason: parsed.reason, sourceRef: parsed.sourceRef };

    return this.run(async (inner) => {
      const claim = await claimStockOperation(inner, key, payload);
      if (claim.replayed) return claim.response as StockOperationResult;
      await this.assertBranch(inner, parsed.branchId);
      await this.assertIngredients(inner, lines.map((line) => line.ingredientId));
      const allowNegative = await this.allowNegative(inner);
      const movements: StockOperationResult["movements"] = [];
      const inventory: Inventory[] = [];
      for (const line of lines) {
        const delta = parseSignedStockQuantity(`-${line.quantity as string}`, "reservation quantity");
        const row = await this.applyDelta(inner, parsed.branchId, line.ingredientId, delta, allowNegative);
        inventory.push(row);
        movements.push(
          await this.recordAdjustment(inner, {
            branchId: parsed.branchId,
            ingredientId: line.ingredientId,
            quantity: quantityString(delta),
            type: "RESERVATION",
            reason: `${parsed.reason} (${parsed.sourceRef})`,
            actorId: parsed.actorId,
          })
        );
      }
      const result = this.finalize(false, parsed.branchId, movements, inventory);
      await completeStockOperation(inner, key, result, parsed.sourceRef);
      return result;
    }, tx);
  }

  private async readReservation(
    tx: Prisma.TransactionClient,
    branchId: string,
    sourceRef: string
  ): Promise<{ key: string; result: StockOperationResult }> {
    const key = stockKey("reserve", branchId, sourceRef);
    const record = await tx.idempotencyKey.findUnique({ where: { scope_key: { scope: STOCK_IDEMPOTENCY_SCOPE, key } } });
    if (!record || record.status !== "COMPLETED" || !record.response) {
      throw new NotFoundException("Stock reservation not found");
    }
    return { key, result: JSON.parse(record.response) as StockOperationResult };
  }

  async releaseReservation(input: unknown, tx?: Prisma.TransactionClient): Promise<StockOperationResult> {
    const parsed = parseReservation(input);
    const key = parsed.idempotencyKey ?? stockKey("release", parsed.branchId, parsed.sourceRef);
    return this.run(async (inner) => {
      const claim = await claimStockOperation(inner, key, {
        branchId: parsed.branchId,
        sourceRef: parsed.sourceRef,
      });
      if (claim.replayed) return claim.response as StockOperationResult;
      const { result: reservation } = await this.readReservation(inner, parsed.branchId, parsed.sourceRef);
      const movements: StockOperationResult["movements"] = [];
      const inventory: Inventory[] = [];
      for (const held of reservation.movements) {
        // Reservation movements are negative holds; release restores their absolute value.
        const delta = parseSignedStockQuantity(quantityString(D(held.quantity).negated()), "release quantity");
        const row = await this.applyDelta(inner, parsed.branchId, held.ingredientId, delta, true);
        inventory.push(row);
        movements.push(
          await this.recordAdjustment(inner, {
            branchId: parsed.branchId,
            ingredientId: held.ingredientId,
            quantity: quantityString(delta),
            type: "RELEASE",
            reason: `${parsed.reason} (${parsed.sourceRef})`,
            actorId: parsed.actorId,
          })
        );
      }
      const result = this.finalize(false, parsed.branchId, movements, inventory);
      await completeStockOperation(inner, key, result, parsed.sourceRef);
      return result;
    }, tx);
  }

  async commitReservation(input: unknown, tx?: Prisma.TransactionClient): Promise<{ committed: boolean; reservation: StockOperationResult }> {
    const parsed = parseReservation(input);
    const key = parsed.idempotencyKey ?? stockKey("reserve-commit", parsed.branchId, parsed.sourceRef);
    return this.run(async (inner) => {
      const claim = await claimStockOperation(inner, key, {
        branchId: parsed.branchId,
        sourceRef: parsed.sourceRef,
      });
      if (claim.replayed) return claim.response as { committed: boolean; reservation: StockOperationResult };
      const { result: reservation } = await this.readReservation(inner, parsed.branchId, parsed.sourceRef);
      const released = await inner.idempotencyKey.findUnique({
        where: {
          scope_key: {
            scope: STOCK_IDEMPOTENCY_SCOPE,
            key: stockKey("release", parsed.branchId, parsed.sourceRef),
          },
        },
        select: { key: true },
      });
      if (released) throw new ConflictException("Released reservations cannot be committed");
      const response = { committed: true, reservation };
      await completeStockOperation(inner, key, response, parsed.sourceRef);
      return response;
    }, tx);
  }

  async transferStock(input: unknown, tx?: Prisma.TransactionClient): Promise<StockOperationResult> {
    const parsed = parseTransferStock(input);
    const quantity = parseStockQuantity(parsed.quantity);
    const key = parsed.idempotencyKey ?? stockKey("transfer", parsed.branchId, parsed.sourceRef);
    const payload = {
      branchId: parsed.branchId,
      destinationBranchId: parsed.destinationBranchId,
      ingredientId: parsed.ingredientId,
      quantity: quantityString(quantity),
      reason: parsed.reason,
      sourceRef: parsed.sourceRef,
    };

    return this.run(async (inner) => {
      const claim = await claimStockOperation(inner, key, payload);
      if (claim.replayed) return claim.response as StockOperationResult;
      if (parsed.branchId === parsed.destinationBranchId) {
        throw new BadRequestException("Source and destination branches must differ");
      }
      await this.assertBranch(inner, parsed.branchId);
      await this.assertBranch(inner, parsed.destinationBranchId);
      await this.assertIngredients(inner, [parsed.ingredientId]);
      const allowNegative = await this.allowNegative(inner);
      const outgoing = await this.applyDelta(
        inner,
        parsed.branchId,
        parsed.ingredientId,
        parseSignedStockQuantity(`-${quantityString(quantity)}`),
        allowNegative
      );
      const incoming = await this.applyDelta(
        inner,
        parsed.destinationBranchId,
        parsed.ingredientId,
        quantity,
        false
      );
      const sharedReason = `TRANSFER:${parsed.sourceRef}`;
      const movements = [
        await this.recordAdjustment(inner, {
          branchId: parsed.branchId,
          ingredientId: parsed.ingredientId,
          quantity: `-${quantityString(quantity)}`,
          type: "TRANSFER_OUT",
          reason: sharedReason,
          actorId: parsed.actorId,
        }),
        await this.recordAdjustment(inner, {
          branchId: parsed.destinationBranchId,
          ingredientId: parsed.ingredientId,
          quantity: quantityString(quantity),
          type: "TRANSFER_IN",
          reason: sharedReason,
          actorId: parsed.actorId,
        }),
      ];
      const result = this.finalize(false, parsed.branchId, movements, [outgoing, incoming]);
      await completeStockOperation(inner, key, result, parsed.sourceRef);
      return result;
    }, tx);
  }

  async returnSupplierStock(input: unknown, tx?: Prisma.TransactionClient): Promise<StockOperationResult> {
    const parsed = parseSupplierReturn(input);
    const quantity = parseStockQuantity(parsed.quantity);
    const key = parsed.idempotencyKey ?? stockKey("supplier-return", parsed.branchId, parsed.sourceRef);
    const payload = {
      branchId: parsed.branchId,
      ingredientId: parsed.ingredientId,
      quantity: quantityString(quantity),
      reason: parsed.reason,
      sourceRef: parsed.sourceRef,
      purchaseOrderItemId: parsed.purchaseOrderItemId ?? null,
    };

    return this.run(async (inner) => {
      const claim = await claimStockOperation(inner, key, payload);
      if (claim.replayed) return claim.response as StockOperationResult;
      await this.assertBranch(inner, parsed.branchId);
      await this.assertIngredients(inner, [parsed.ingredientId]);
      if (parsed.purchaseOrderItemId) {
        const item = await inner.purchaseOrderItem.findUnique({
          where: { id: parsed.purchaseOrderItemId },
          include: { po: { select: { branchId: true } } },
        });
        if (!item || item.ingredientId !== parsed.ingredientId || item.po.branchId !== parsed.branchId) {
          throw new BadRequestException("Purchase order item does not match this branch and ingredient");
        }
        if (D(item.receivedQty).lt(quantity)) {
          throw new BadRequestException("Supplier return exceeds the received quantity");
        }
        await inner.purchaseOrderItem.update({
          where: { id: item.id },
          data: { receivedQty: { decrement: quantityString(quantity) } },
        });
      }
      const row = await this.applyDelta(
        inner,
        parsed.branchId,
        parsed.ingredientId,
        parseSignedStockQuantity(`-${quantityString(quantity)}`),
        await this.allowNegative(inner)
      );
      const movement = await this.recordAdjustment(inner, {
        branchId: parsed.branchId,
        ingredientId: parsed.ingredientId,
        quantity: `-${quantityString(quantity)}`,
        type: "SUPPLIER_RETURN",
        reason: `${parsed.reason} (${parsed.sourceRef})`,
        actorId: parsed.actorId,
      });
      const result = this.finalize(false, parsed.branchId, [movement], [row]);
      await completeStockOperation(inner, key, result, parsed.sourceRef);
      return result;
    }, tx);
  }

  /** Reduce both the batch and aggregate stock in one idempotent transaction. */
  async writeOffBatch(input: unknown, tx?: Prisma.TransactionClient): Promise<StockOperationResult> {
    const parsed = parseAdjustStock({
      ...(input as Record<string, unknown>),
      type:
        (input as { usageType?: string })?.usageType === "WASTAGE" ? "WASTAGE" : "SPOILAGE",
    });
    const batchId = requiredIdentifier((input as { batchId?: unknown }).batchId, "batchId");
    const branchId = requiredIdentifier(parsed.branchId, "branchId");
    const quantity = parseStockQuantity(parsed.quantity);
    const sourceRef = legacySourceRef("batch-writeoff", parsed.sourceRef, parsed.idempotencyKey);
    const reason = parsed.reason?.trim();
    if (!reason) throw new BadRequestException("A reason is required for manual stock changes");
    const key = parsed.idempotencyKey ?? stockKey("batch-writeoff", branchId, sourceRef);

    return this.run(async (inner) => {
      const claim = await claimStockOperation(inner, key, {
        branchId,
        batchId,
        quantity: quantityString(quantity),
        reason,
        sourceRef,
      });
      if (claim.replayed) return claim.response as StockOperationResult;
      const batch = await inner.ingredientBatch.findUnique({ where: { id: batchId } });
      if (!batch || batch.branchId !== branchId || batch.ingredientId !== parsed.ingredientId) {
        throw new BadRequestException("Batch does not match this branch and ingredient");
      }
      const reduced = await inner.ingredientBatch.updateMany({
        where: { id: batchId, quantity: { gte: quantityString(quantity) } },
        data: { quantity: { decrement: quantityString(quantity) } },
      });
      if (reduced.count !== 1) throw new BadRequestException("Write-off quantity exceeds remaining batch quantity");
      await inner.batchUsage.create({
        data: {
          batchId,
          quantity: quantityString(quantity),
          usageType: parsed.type === "WASTAGE" ? "WASTAGE" : "SPOILAGE",
          reason,
          userId: parsed.actorId ?? null,
        },
      });
      const row = await this.applyDelta(
        inner,
        branchId,
        parsed.ingredientId,
        parseSignedStockQuantity(`-${quantityString(quantity)}`),
        await this.allowNegative(inner)
      );
      const movement = await this.recordAdjustment(inner, {
        branchId,
        ingredientId: parsed.ingredientId,
        quantity: `-${quantityString(quantity)}`,
        type: parsed.type,
        reason,
        actorId: parsed.actorId,
      });
      const result = this.finalize(false, branchId, [movement], [row]);
      await completeStockOperation(inner, key, result, sourceRef);
      return result;
    }, tx);
  }

  /** Variance report between aggregate stock and active batch quantities. */
  async getReconciliation(branchId: string, ingredientId: string) {
    await this.assertBranch(this.prisma, branchId);
    await this.assertIngredients(this.prisma, [ingredientId]);
    const inventory = await this.prisma.inventory.findUnique({
      where: { branchId_ingredientId: { branchId, ingredientId } },
    });
    const batches = await this.prisma.ingredientBatch.findMany({
      where: { branchId, ingredientId, quantity: { gt: 0 } },
      select: { id: true, quantity: true },
    });
    const batchTotal = batches.reduce((sum, row) => sum.plus(D(row.quantity)), D(0));
    const current = inventory ? D(inventory.quantity) : D(0);
    return {
      branchId,
      ingredientId,
      current: quantityString(current),
      batchTotal: quantityString(batchTotal),
      variance: quantityString(batchTotal.minus(current)),
      batchCount: batches.length,
    };
  }

  async reconcileStock(input: unknown, tx?: Prisma.TransactionClient): Promise<StockOperationResult> {
    const parsed = parseReconcileStock(input);
    const key = parsed.idempotencyKey ?? stockKey("reconcile", parsed.branchId, parsed.sourceRef);
    return this.run(async (inner) => {
      const claim = await claimStockOperation(inner, key, {
        branchId: parsed.branchId,
        ingredientId: parsed.ingredientId,
        reason: parsed.reason,
        sourceRef: parsed.sourceRef,
      });
      if (claim.replayed) return claim.response as StockOperationResult;
      await this.assertBranch(inner, parsed.branchId);
      await this.assertIngredients(inner, [parsed.ingredientId]);
      const inventory = await inner.inventory.findUnique({
        where: { branchId_ingredientId: { branchId: parsed.branchId, ingredientId: parsed.ingredientId } },
      });
      const batchRows = await inner.ingredientBatch.findMany({
        where: { branchId: parsed.branchId, ingredientId: parsed.ingredientId, quantity: { gt: 0 } },
        select: { quantity: true },
      });
      if (!batchRows.length) throw new BadRequestException("No active batches are available for reconciliation");
      const batchTotal = batchRows.reduce((sum, row) => sum.plus(D(row.quantity)), D(0));
      const current = inventory ? D(inventory.quantity) : D(0);
      const variance = batchTotal.minus(current);
      let result: StockOperationResult;
      if (variance.isZero()) {
        result = this.finalize(false, parsed.branchId, [], inventory ? [inventory] : []);
      } else {
        const row = await this.applyDelta(
          inner,
          parsed.branchId,
          parsed.ingredientId,
          parseSignedStockQuantity(quantityString(variance)),
          false
        );
        const movement = await this.recordAdjustment(inner, {
          branchId: parsed.branchId,
          ingredientId: parsed.ingredientId,
          quantity: quantityString(variance),
          type: "RECONCILIATION",
          reason: `${parsed.reason} (${parsed.sourceRef})`,
          actorId: parsed.actorId,
        });
        result = this.finalize(false, parsed.branchId, [movement], [row]);
      }
      await completeStockOperation(inner, key, result, parsed.sourceRef);
      return result;
    }, tx);
  }

  async movementHistory(query: unknown) {
    const parsed = parseMovementQuery(query);
    const where: Prisma.StockAdjustmentWhereInput = {
      ...(parsed.branchId ? { branchId: parsed.branchId } : {}),
      ...(parsed.ingredientId ? { ingredientId: parsed.ingredientId } : {}),
      ...(parsed.type ? { type: parsed.type } : {}),
      ...(parsed.from || parsed.to
        ? {
            createdAt: {
              ...(parsed.from ? { gte: new Date(parsed.from) } : {}),
              ...(parsed.to ? { lte: new Date(parsed.to) } : {}),
            },
          }
        : {}),
    };
    const adjustments = await this.prisma.stockAdjustment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: parsed.limit,
    });
    const batchIds = parsed.ingredientId
      ? (
          await this.prisma.ingredientBatch.findMany({
            where: { ingredientId: parsed.ingredientId, ...(parsed.branchId ? { branchId: parsed.branchId } : {}) },
            select: { id: true },
          })
        ).map((row) => row.id)
      : (
          await this.prisma.ingredientBatch.findMany({
            where: parsed.branchId ? { branchId: parsed.branchId } : {},
            select: { id: true },
          })
        ).map((row) => row.id);
    const usages = await this.prisma.batchUsage.findMany({
      where: {
        ...(batchIds.length ? { batchId: { in: batchIds } } : { batchId: "" }),
        ...(parsed.type ? { usageType: parsed.type } : {}),
        ...(parsed.from || parsed.to
          ? {
              createdAt: {
                ...(parsed.from ? { gte: new Date(parsed.from) } : {}),
                ...(parsed.to ? { lte: new Date(parsed.to) } : {}),
              },
            }
          : {}),
      },
      orderBy: { createdAt: "desc" },
      take: parsed.limit,
    });
    return [
      ...adjustments.map((row) => ({
        source: "STOCK_ADJUSTMENT" as const,
        id: row.id,
        branchId: row.branchId,
        ingredientId: row.ingredientId,
        quantity: quantityString(row.quantity),
        type: row.type,
        reason: row.reason,
        actorId: row.userId,
        createdAt: row.createdAt.toISOString(),
      })),
      ...usages.map((row) => ({
        source: "BATCH_USAGE" as const,
        id: row.id,
        branchId: null,
        ingredientId: null,
        quantity: `-${quantityString(row.quantity)}`,
        type: row.usageType,
        reason: row.reason,
        actorId: row.userId,
        createdAt: row.createdAt.toISOString(),
      })),
    ]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, parsed.limit);
  }

  async stockStatus(branchId: string) {
    await this.assertBranch(this.prisma, branchId);
    const rows = await this.prisma.inventory.findMany({
      where: { branchId },
      include: { ingredient: true },
      orderBy: { ingredient: { name: "asc" } },
    });
    return rows.map((row) => {
      const current = D(row.quantity);
      const min = D(row.ingredient.minStock);
      const reorder = D(row.ingredient.reorderPoint);
      const status = current.lte(min) || current.lte(reorder) ? (current.isZero() ? "OUT" : "LOW") : "OK";
      return {
        branchId,
        ingredientId: row.ingredientId,
        name: row.ingredient.name,
        unit: row.ingredient.unit,
        quantity: quantityString(current),
        minStock: quantityString(min),
        reorderPoint: quantityString(reorder),
        status,
      };
    });
  }

  async createPurchaseOrder(input: unknown, actorId?: string | null) {
    const parsed = parsePurchaseOrderCreate(input);
    await this.assertBranch(this.prisma, parsed.branchId);
    const supplier = await this.prisma.supplier.findUnique({ where: { id: parsed.supplierId }, select: { id: true } });
    if (!supplier) throw new BadRequestException("Supplier not found");
    const items = parsed.items.map((item) => ({
      ingredientId: item.ingredientId,
      quantity: quantityString(parseStockQuantity(item.quantity)),
      unitCost: moneyString(parseStockMoney(item.unitCost)),
    }));
    await this.assertIngredients(this.prisma, items.map((item) => item.ingredientId));
    const subtotal = items.reduce(
      (sum, item) => sum.plus(D(item.quantity).times(D(item.unitCost))),
      D(0)
    );
    const taxRate = parseTaxRate(parsed.taxRate);
    const tax = calculateGst(subtotal, taxRate, parsed.interState ?? false);
    const total = subtotal.plus(tax.cgst).plus(tax.sgst).plus(tax.igst);

    const order = await this.prisma.$transaction(async (tx) => {
      const created = await tx.purchaseOrder.create({
        data: {
          supplierId: parsed.supplierId,
          branchId: parsed.branchId,
          status: parsed.status,
          // Server-calculated; a client-supplied total is never trusted.
          total: moneyString(total),
          items: { create: items.map((item) => ({ ...item, receivedQty: "0.000" })) },
        },
        include: { supplier: true, items: { include: { ingredient: true } } },
      });
      await tx.setting.create({
        data: {
          key: `${TAX_PREFIX}${created.id}`,
          value: JSON.stringify({
            subtotal: moneyString(subtotal),
            taxRate: taxRate.toString(),
            cgst: moneyString(tax.cgst),
            sgst: moneyString(tax.sgst),
            igst: moneyString(tax.igst),
            taxTotal: moneyString(tax.total),
            total: moneyString(total),
            actorId: actorId ?? null,
          }),
        },
      });
      return created;
    });
    return { ...order, tax: await this.getPurchaseOrderTax(order.id) };
  }

  async getPurchaseOrderTax(purchaseOrderId: string) {
    const row = await this.prisma.setting.findUnique({ where: { key: `${TAX_PREFIX}${purchaseOrderId}` } });
    return parseSetting<Record<string, string | null>>(row?.value ?? null);
  }

  async approvePurchaseOrder(purchaseOrderId: string, input: unknown, actorId?: string | null) {
    const parsed = parsePurchaseOrderApprove(input);
    const key = parsed.idempotencyKey ?? stockKey("po-approve", parsed.branchId, parsed.sourceRef);
    return this.run(async (inner) => {
      const claim = await claimStockOperation(inner, key, {
        purchaseOrderId,
        branchId: parsed.branchId,
        sourceRef: parsed.sourceRef,
      });
      if (claim.replayed) return claim.response as { id: string; status: string; replayed: boolean };
      const order = await inner.purchaseOrder.findUnique({ where: { id: purchaseOrderId } });
      if (!order || order.branchId !== parsed.branchId) throw new NotFoundException("Purchase order not found");
      if (order.status === "CANCELLED") throw new ConflictException("Cancelled purchase orders cannot be approved");
      if (order.status !== "DRAFT") throw new ConflictException("Only draft purchase orders can be approved");
      const updated = await inner.purchaseOrder.update({
        where: { id: order.id },
        data: { status: "ORDERED" },
      });
      const result = { id: updated.id, status: updated.status, replayed: false, actorId: actorId ?? null };
      await completeStockOperation(inner, key, result, updated.id);
      return result;
    });
  }

  /** Goods receipt: inventory + PO received quantity + ledger + optional lot are atomic. */
  async receivePurchaseOrder(input: unknown, tx?: Prisma.TransactionClient): Promise<StockOperationResult> {
    const parsed = parseReceivePurchaseOrder(input);
    const key =
      parsed.idempotencyKey ?? stockKey("receive", parsed.branchId, parsed.purchaseOrderId, parsed.sourceRef);
    const payload = {
      branchId: parsed.branchId,
      purchaseOrderId: parsed.purchaseOrderId,
      sourceRef: parsed.sourceRef,
      lines: parsed.lines.map((line) => ({
        purchaseOrderItemId: line.purchaseOrderItemId,
        quantity: quantityString(parseStockQuantity(line.quantity)),
      })),
    };

    return this.run(async (inner) => {
      const claim = await claimStockOperation(inner, key, payload);
      if (claim.replayed) return claim.response as StockOperationResult;
      const order = await inner.purchaseOrder.findUnique({
        where: { id: parsed.purchaseOrderId },
        include: { items: true },
      });
      if (!order || order.branchId !== parsed.branchId) throw new NotFoundException("Purchase order not found");
      if (order.status === "CANCELLED" || order.status === "RECEIVED") {
        throw new ConflictException("This purchase order cannot receive more stock");
      }
      const updates: Array<{ itemId: string; ingredientId: string; quantity: string }> = [];
      for (const line of parsed.lines) {
        const item = order.items.find((candidate) => candidate.id === line.purchaseOrderItemId);
        if (!item) throw new BadRequestException("Purchase order item not found on this order");
        const quantity = parseStockQuantity(line.quantity);
        const remaining = D(item.quantity).minus(D(item.receivedQty));
        if (quantity.gt(remaining)) {
          throw new BadRequestException("Received quantity exceeds the outstanding purchase order quantity");
        }
        if (line.batchCode || line.expiryDate) {
          if (!line.batchCode || !line.expiryDate) {
            throw new BadRequestException("batchCode and expiryDate must be supplied together");
          }
          const batchCode = line.batchCode.trim().slice(0, 64);
          const duplicate = await inner.ingredientBatch.findUnique({
            where: {
              branchId_ingredientId_batchCode: {
                branchId: parsed.branchId,
                ingredientId: item.ingredientId,
                batchCode,
              },
            },
            select: { id: true },
          });
          if (duplicate) throw new ConflictException("Batch code already exists for this ingredient and branch");
          await inner.ingredientBatch.create({
            data: {
              batchCode,
              branchId: parsed.branchId,
              ingredientId: item.ingredientId,
              quantity: quantityString(quantity),
              expiryDate: new Date(`${line.expiryDate}T00:00:00.000Z`),
              supplierId: order.supplierId,
              purchaseOrderId: order.id,
              purchaseOrderItemId: item.id,
              unitCost: moneyString(item.unitCost),
              receivedAt: new Date(),
              notes: parsed.reason ?? `PO receipt ${parsed.sourceRef}`,
            },
          });
        }
        updates.push({
          itemId: item.id,
          ingredientId: item.ingredientId,
          quantity: quantityString(quantity),
        });
      }

      const movements: StockOperationResult["movements"] = [];
      const inventory: Inventory[] = [];
      for (const line of updates) {
        const row = await this.applyDelta(
          inner,
          parsed.branchId,
          line.ingredientId,
          parseSignedStockQuantity(line.quantity),
          false
        );
        await inner.purchaseOrderItem.update({
          where: { id: line.itemId },
          data: { receivedQty: { increment: line.quantity } },
        });
        movements.push(
          await this.recordAdjustment(inner, {
            branchId: parsed.branchId,
            ingredientId: line.ingredientId,
            quantity: line.quantity,
            type: "RECEIPT",
            reason: `PO_RECEIPT:${order.id}:${parsed.sourceRef}`,
            actorId: parsed.actorId,
          })
        );
        inventory.push(row);
      }
      const allReceived = await inner.purchaseOrderItem.findMany({
        where: { purchaseOrderId: order.id },
        select: { quantity: true, receivedQty: true },
      });
      const fullyReceived = allReceived.every((item) => D(item.receivedQty).gte(D(item.quantity)));
      await inner.purchaseOrder.update({
        where: { id: order.id },
        data: { status: fullyReceived ? "RECEIVED" : "ORDERED" },
      });
      const result = this.finalize(false, parsed.branchId, movements, inventory);
      await completeStockOperation(inner, key, result, order.id);
      return result;
    }, tx);
  }

  /** Provisional supplier ledger on the existing Setting table (see E3 result for schema proposal). */
  async recordSupplierDocument(input: unknown, kind: "INVOICE" | "PAYMENT", actorId?: string | null): Promise<SupplierDocumentRecord> {
    const parsed = parseSupplierDocument(input);
    const supplier = await this.prisma.supplier.findUnique({
      where: { id: parsed.supplierId },
      select: { id: true },
    });
    if (!supplier) throw new BadRequestException("Supplier not found");
    if (parsed.purchaseOrderId) {
      const order = await this.prisma.purchaseOrder.findUnique({
        where: { id: parsed.purchaseOrderId },
        select: { supplierId: true },
      });
      if (!order || order.supplierId !== parsed.supplierId) {
        throw new BadRequestException("Purchase order does not belong to this supplier");
      }
    }
    const amount = parseStockMoney(parsed.amount);
    const taxRate = parseTaxRate(parsed.taxRate);
    const tax = kind === "INVOICE" ? calculateGst(amount, taxRate, parsed.interState ?? false) : null;
    const subtotal = tax ? moneyString(amount) : null;
    const totalWithTax = tax ? moneyString(D(amount).plus(tax.cgst).plus(tax.sgst).plus(tax.igst)) : moneyString(amount);
    const prefix = kind === "INVOICE" ? INVOICE_PREFIX : PAYMENT_PREFIX;
    const settingKey = `${prefix}${parsed.supplierId}:${parsed.reference}`;
    const opKey = parsed.idempotencyKey ?? stockKey(kind === "INVOICE" ? "supplier-invoice" : "supplier-payment", parsed.supplierId, parsed.reference);

    return this.prisma.$transaction(async (tx) => {
      const claim = await claimStockOperation(tx, opKey, {
        supplierId: parsed.supplierId,
        reference: parsed.reference,
        amount: moneyString(amount),
        kind,
      });
      if (claim.replayed) return claim.response as SupplierDocumentRecord;
      const existing = await tx.setting.findUnique({ where: { key: settingKey } });
      if (existing) throw new ConflictException("Supplier document reference already exists");
      const record: SupplierDocumentRecord = {
        kind,
        supplierId: parsed.supplierId,
        reference: parsed.reference,
        amount: totalWithTax,
        purchaseOrderId: parsed.purchaseOrderId ?? null,
        subtotal,
        tax: tax ? moneyString(tax.total) : null,
        createdAt: new Date().toISOString(),
        actorId: actorId ?? null,
      };
      await tx.setting.create({ data: { key: settingKey, value: JSON.stringify(record) } });
      await completeStockOperation(tx, opKey, record, parsed.reference);
      return record;
    });
  }

  private async listSupplierDocuments(prefix: string, supplierId: string): Promise<SupplierDocumentRecord[]> {
    const rows = await this.prisma.setting.findMany({
      where: { key: { startsWith: `${prefix}${supplierId}:` } },
      orderBy: { key: "asc" },
    });
    return rows
      .map((row) => parseSetting<SupplierDocumentRecord>(row.value))
      .filter((row): row is SupplierDocumentRecord => row !== null);
  }

  async supplierBalance(supplierId: string) {
    const supplier = await this.prisma.supplier.findUnique({ where: { id: supplierId }, select: { id: true } });
    if (!supplier) throw new NotFoundException("Supplier not found");
    const [invoices, payments, orders] = await Promise.all([
      this.listSupplierDocuments(INVOICE_PREFIX, supplierId),
      this.listSupplierDocuments(PAYMENT_PREFIX, supplierId),
      this.prisma.purchaseOrder.findMany({
        where: { supplierId, status: { in: ["DRAFT", "ORDERED"] } },
        select: { id: true, total: true, status: true },
      }),
    ]);
    const invoiced = invoices.reduce((sum, row) => sum.plus(D(row.amount)), D(0));
    const paid = payments.reduce((sum, row) => sum.plus(D(row.amount)), D(0));
    const openOrders = orders.reduce((sum, row) => sum.plus(D(row.total)), D(0));
    return {
      supplierId,
      invoices,
      payments,
      invoiced: moneyString(invoiced),
      paid: moneyString(paid),
      outstanding: moneyString(invoiced.minus(paid)),
      openPurchaseOrderValue: moneyString(openOrders),
    };
  }
}
