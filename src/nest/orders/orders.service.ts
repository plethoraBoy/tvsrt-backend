import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { D, calculateOrderTotals, str, toMinor } from "../common/money";
import { PrismaService } from "../prisma/prisma.service";
import { IdempotencyService } from "../common/idempotency.service";
import { AuditService, AuditContext } from "../audit/audit.service";
import { ensureInvoiceForOrder } from "../common/invoice";
import { reverseOrderStock } from "../../lib/stock.js";
import { recomputeTableStatus } from "../../lib/table-status.js";
import { socket } from "../../lib/socket.js";
import { generateOrderNumber, isUniqueConstraintError, ORDER_NUMBER_MAX_RETRIES } from "../../lib/order-number.js";
import { DEFAULT_KITCHEN_STATION, isOrderItemStatus } from "../../lib/order-item-status.js";
import { randomUUID } from "crypto";
import type { AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { assertBranchAccess, scopedBranchId } from "../common/branch-scope";
import { RetryableRequestException } from "../common/retryable-request.exception";
import { ACTIVE_ORDER_STATUSES } from "../floors/order-status";
import type { CreateSplitsInput, LinkTableInput, SettleSplitInput } from "./orders.schemas";
import { splitByPercentages, splitEvenly, validateCustomAmounts } from "./split-allocation";
import { parseSplitPlan, serializeSplitPlan, splitSettingKey, type Split, type SplitPlan } from "./split-state";

interface OrderItemInput {
  menuItemId: string;
  variantName?: string;
  quantity: number;
  addons?: Array<{ addonId?: string; name?: string; addonName?: string; price?: string | number; quantity?: number }>;
  discount?: string | number;
  notes?: string;
}

export interface CreateOrderInput {
  branchId: string;
  /** Client-generated UUID from the mobile POS; unique so retries cannot duplicate an order. */
  clientId?: string | null;
  tableId?: string | null;
  customerId?: string | null;
  type?: string;
  items: OrderItemInput[];
  discount?: string | number;
  serviceCharge?: string | number;
  deliveryCharge?: string | number;
  notes?: string;
  interState?: boolean;
}

export interface OrderListQuery {
  branchId?: string;
  status?: string;
  type?: string;
  search?: string;
  orderNumber?: string;
  from?: Date;
  to?: Date;
  pagination?: { skip: number; take: number };
}

const ORDER_INCLUDE = {
  items: { include: { addons: true, menuItem: true } },
  table: true,
  customer: true,
  payments: true,
  kitchenTickets: true,
  invoice: true,
} satisfies Prisma.OrderInclude;

/** Forward-only POS workflow. Cancellation uses the dedicated permission route. */
const ORDER_TRANSITIONS: Record<string, readonly string[]> = {
  PENDING: ["ACCEPTED", "PREPARING", "READY", "SERVED", "COMPLETED", "CANCELLED"],
  ACCEPTED: ["PREPARING", "READY", "SERVED", "COMPLETED", "CANCELLED"],
  PREPARING: ["READY", "SERVED", "COMPLETED", "CANCELLED"],
  READY: ["SERVED", "COMPLETED", "CANCELLED"],
  SERVED: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

const ORDER_STATUSES = new Set(Object.keys(ORDER_TRANSITIONS));

@Injectable()
export class OrdersService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(AuditService) private readonly audit: AuditService
  ) {}

  /** Absent pagination keeps the historical `take: 200` behaviour. */
  list(query: OrderListQuery) {
    const args: Prisma.OrderFindManyArgs = {
      where: this.listWhere(query),
      include: ORDER_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: query.pagination ? query.pagination.take : 200,
      ...(query.pagination ? { skip: query.pagination.skip } : {}),
    };
    return this.prisma.order.findMany(args);
  }

  count(query: OrderListQuery) {
    return this.prisma.order.count({ where: this.listWhere(query) });
  }

  private listWhere(query: OrderListQuery): Prisma.OrderWhereInput {
    const and: Prisma.OrderWhereInput[] = [];
    if (query.search) and.push({ orderNumber: { contains: query.search } });
    if (query.orderNumber) and.push({ orderNumber: query.orderNumber });
    return {
      deletedAt: null,
      ...(query.branchId ? { branchId: query.branchId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.type ? { type: query.type } : {}),
      ...(query.from || query.to
        ? { createdAt: { ...(query.from ? { gte: query.from } : {}), ...(query.to ? { lte: query.to } : {}) } }
        : {}),
      ...(and.length ? { AND: and } : {}),
    };
  }

  get(id: string) {
    return this.prisma.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
  }

  async assertOrderAccess(id: string, user: AuthenticatedUser | undefined) {
    const order = await this.prisma.order.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, branchId: true },
    });
    if (!order) throw new NotFoundException(`Order ${id} not found`);
    assertBranchAccess(user, order.branchId);
    return order;
  }

  async create(input: CreateOrderInput, user: AuthenticatedUser | undefined, idempotencyKey?: string, context: AuditContext = {}) {
    if (!input.items?.length) throw new BadRequestException("At least one item is required");
    if (input.items.some((item) => !Number.isInteger(Number(item.quantity)) || Number(item.quantity) <= 0)) {
      throw new BadRequestException("Item quantities must be positive integers");
    }
    const monetaryInputs = [
      input.discount ?? 0,
      input.serviceCharge ?? 0,
      input.deliveryCharge ?? 0,
      ...input.items.flatMap((item) => [
        item.discount ?? 0,
        ...(item.addons ?? []).map((addon) => addon.price ?? 0),
      ]),
    ];
    if (monetaryInputs.some((value) => D(value).isNegative())) {
      throw new BadRequestException("Discounts, charges and add-on prices cannot be negative");
    }

    const auditData: { orderTotals: ReturnType<typeof calculateOrderTotals> | null } = { orderTotals: null };
    const result = await this.idempotency.run("orders.create", idempotencyKey, input, async () => {
      const taxConfig = await this.prisma.taxConfig.findFirst({ where: { active: true } });
      const intraRate = taxConfig ? D(taxConfig.cgst).plus(taxConfig.sgst) : null;
      const interRate = taxConfig ? D(taxConfig.igst) : null;
      const interState = !!input.interState || (!!taxConfig && D(taxConfig.igst).gt(0));

      const menuIds = [...new Set(input.items.map((item) => item.menuItemId))];
      const menuItems = await this.prisma.menuItem.findMany({
        // Soft-deleted rows must never be orderable. Availability is checked
        // explicitly below so the client receives a meaningful validation error.
        where: { id: { in: menuIds }, deletedAt: null },
        include: {
          variants: true,
          recipes: { include: { items: true } },
          addonGroups: { include: { addonGroup: { include: { addons: true } } } },
        },
      });
      const byId = new Map(menuItems.map((item) => [item.id, item]));

      // Never trust client-supplied add-on prices. Resolve every add-on from
      // the menu configuration for that item and compute its price server-side.
      const resolvedAddons = input.items.map((item) => {
        const menuItem = byId.get(item.menuItemId);
        if (!menuItem) throw new NotFoundException(`Menu item ${item.menuItemId} not found`);
        if (!menuItem.available) throw new BadRequestException(`Menu item ${menuItem.name} is not available`);
        const allowed = menuItem.addonGroups.flatMap((group) => group.addonGroup.addons);
        return (item.addons ?? []).flatMap((requested) => {
          const quantity = Math.max(1, Math.floor(Number(requested.quantity) || 1));
          if (requested.addonId) {
            const match = allowed.find((addon) => addon.id === requested.addonId);
            if (!match || !match.available) {
              throw new BadRequestException(`Add-on ${requested.addonId} is not available for this menu item`);
            }
            return [{ addonName: match.name, price: D(match.price), quantity }];
          }
          const names = String(requested.name ?? requested.addonName ?? "")
            .split(",")
            .map((name) => name.trim())
            .filter(Boolean);
          if (!names.length) throw new BadRequestException("Add-on name or addonId is required");
          const matches = allowed.filter((addon) => names.includes(addon.name) && addon.available);
          if (matches.length !== names.length) {
            throw new BadRequestException("Add-on is not available for this menu item");
          }
          return matches.map((addon) => ({ addonName: addon.name, price: D(addon.price), quantity }));
        });
      });

      const lineInputs = input.items.map((item, index) => {
        const menuItem = byId.get(item.menuItemId)!;
        let unitPrice = D(menuItem.price);
        if (item.variantName) {
          const variant = menuItem.variants.find((candidate) => candidate.name === item.variantName);
          // A variant changes the selling price. Silently falling back to the
          // base price would under-charge and corrupt the order ledger.
          if (!variant || !variant.available) {
            throw new BadRequestException(`Variant ${item.variantName} is not available for this menu item`);
          }
          unitPrice = unitPrice.plus(variant.priceDelta);
        } else if (menuItem.hasVariants && menuItem.variants.some((candidate) => candidate.available)) {
          throw new BadRequestException(`Variant is required for ${menuItem.name}`);
        }
        const addonTotal = resolvedAddons[index].reduce(
          (sum, addon) => sum.plus(addon.price.times(addon.quantity)),
          D(0)
        );
        const rate = interState ? (interRate ?? D(menuItem.taxRate)) : (intraRate ?? D(menuItem.taxRate));
        return { unitPrice, addonTotal, quantity: Number(item.quantity), discount: item.discount ?? 0, taxRate: rate, interState };
      });

      let totals;
      try {
        totals = calculateOrderTotals(lineInputs, {
          orderDiscount: input.discount ?? 0,
          serviceCharge: input.serviceCharge ?? 0,
          deliveryCharge: input.deliveryCharge ?? 0,
          interState,
        });
      } catch (error) {
        if (error instanceof Error && error.message === "order.discountTooHigh") {
          throw new BadRequestException("order.discountTooHigh");
        }
        throw error;
      }
      auditData.orderTotals = totals;

      const itemCreates = input.items.map((item, index) => {
        const menuItem = byId.get(item.menuItemId)!;
        const line = totals.lines[index];
        const unitPrice = lineInputs[index].unitPrice.plus(lineInputs[index].addonTotal);
        return {
          menuItemId: item.menuItemId,
          variantName: item.variantName ?? null,
          quantity: Number(item.quantity),
          unitPrice: str(unitPrice),
          discount: str(line.discount),
          tax: str(line.tax.total),
          total: str(line.total),
          notes: item.notes ?? null,
          addons: {
            create: resolvedAddons[index].map((addon) => ({
              addonName: addon.addonName,
              price: str(addon.price),
              quantity: addon.quantity,
            })),
          },
          _station: menuItem.station,
        };
      });

      const stations = new Set(itemCreates.map((item) => item._station || DEFAULT_KITCHEN_STATION));
      const consumption = new Map<string, Prisma.Decimal>();
      for (const item of input.items) {
        const menuItem = byId.get(item.menuItemId);
        for (const recipe of menuItem?.recipes ?? []) {
          for (const recipeItem of recipe.items) {
            const quantity = D(recipeItem.quantity).times(item.quantity);
            const previous = consumption.get(recipeItem.ingredientId) ?? D(0);
            consumption.set(recipeItem.ingredientId, previous.plus(quantity));
          }
        }
      }

      // Every item that is prepared gets a kitchen ticket (grouped by station).
      // There is no "digital only" order type in this schema, so all order
      // types - DINE_IN, TAKEAWAY, DELIVERY, COUNTER and ONLINE - are ticketed.
      const ticketStations = [...stations];
      let order: Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;
      for (let attempt = 0; ; attempt += 1) {
        try {
          order = await this.prisma.$transaction(async (tx) => {
            const created = await tx.order.create({
              data: {
                orderNumber: generateOrderNumber(),
                branchId: input.branchId,
                clientId: input.clientId ?? null,
                tableId: input.tableId ?? null,
                customerId: input.customerId ?? null,
                type: input.type ?? "DINE_IN",
                subtotal: str(totals.subtotal),
                discount: str(totals.discount),
                tax: str(totals.tax),
                serviceCharge: str(totals.serviceCharge),
                deliveryCharge: str(totals.deliveryCharge),
                total: str(totals.total),
                notes: input.notes ?? null,
                createdById: user?.id ?? null,
                items: {
                  create: itemCreates.map(({ _station: _ignored, ...item }) => item),
                },
              },
              include: ORDER_INCLUDE,
            });

            await tx.kitchenTicket.createMany({
              data: ticketStations.map((station) => ({ orderId: created.id, station })),
            });

            if (input.tableId && (!input.type || input.type === "DINE_IN")) {
              await tx.diningTable.update({ where: { id: input.tableId }, data: { status: "OCCUPIED" } });
            }

            for (const [ingredientId, quantity] of consumption) {
              const location = { branchId_ingredientId: { branchId: input.branchId, ingredientId } };
              const current = await tx.inventory.findUnique({ where: location });
              if (!current || D(current.quantity).lt(quantity)) {
                throw new BadRequestException(`Insufficient stock for ingredient ${ingredientId}`);
              }
              const deducted = await tx.inventory.updateMany({
                where: {
                  branchId: input.branchId,
                  ingredientId,
                  quantity: { gte: quantity },
                },
                data: { quantity: { decrement: str(quantity) } },
              });
              if (deducted.count !== 1) throw new RetryableRequestException("Inventory changed concurrently; retry the order");
            }
            return created;
          });
          break;
        } catch (error) {
          if (!isUniqueConstraintError(error) || attempt >= ORDER_NUMBER_MAX_RETRIES) throw error;
        }
      }

      return order;
    });

    if (!result.replayed && auditData.orderTotals) {
      const created = result.value;
      const totals = auditData.orderTotals;
      await this.audit.record(
        "CREATE",
        "Order",
        created.id,
        {
          orderNumber: created.orderNumber,
          total: totals.total.toNumber(),
          cgst: totals.cgst.toNumber(),
          sgst: totals.sgst.toNumber(),
          igst: totals.igst.toNumber(),
        },
        { ...context, userId: user?.id }
      );
      socket.io?.to(`branch:${created.branchId}`).emit("order:new", created);
      socket.io?.to(`kitchen:${created.branchId}`).emit("order:new", created);
    }
    return result.value;
  }

  async updateStatus(
    id: string,
    status: string,
    reason?: string,
    context: AuditContext = {},
    options: { allowCancelled?: boolean } = {}
  ) {
    if (!ORDER_STATUSES.has(status)) throw new BadRequestException("Invalid order status");
    if (status === "CANCELLED" && !options.allowCancelled) {
      throw new BadRequestException("Use the cancel endpoint to cancel an order");
    }

    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        items: { include: { menuItem: { include: { recipes: { include: { items: true } } } } } },
        payments: true,
        table: true,
      },
    });
    if (!order) throw new NotFoundException(`Order ${id} not found`);
    // Cancellation is idempotent: a retry must not fail or re-credit stock.
    if (status === "CANCELLED" && order.status === "CANCELLED") return order;
    if (!ORDER_TRANSITIONS[order.status]?.includes(status)) {
      throw new ConflictException(`Cannot change order status from ${order.status} to ${status}`);
    }
    if (status === "COMPLETED") {
      const paid = order.payments.reduce((sum, payment) => sum.plus(payment.amount), D(0));
      if (paid.lt(D(order.total).minus("0.01"))) {
        throw new ConflictException("Order must be fully paid before it can be completed");
      }
    }

    const shouldReverseStock = status === "CANCELLED" && order.status !== "CANCELLED";
    const updated = await this.prisma.$transaction(async (tx) => {
      if (shouldReverseStock) {
        // Lock the row before checking the ledger: a concurrent payment must
        // not slip in between the check and the cancellation write.
        await tx.order.update({ where: { id }, data: { updatedAt: new Date() } });
        // Cancelling returns stock but does not move money. Block the path
        // while a successful payment is still unrefunded so a cancelled order
        // can never keep the cash and the ingredients.
        const payments = await tx.payment.findMany({ where: { orderId: id } });
        const paid = payments
          .filter((payment) => payment.status === "SUCCESS")
          .reduce((sum, payment) => sum.plus(payment.amount), D(0));
        const refunded = await tx.refund.aggregate({ where: { orderId: id }, _sum: { amount: true } });
        if (paid.gt(D(refunded._sum.amount ?? 0).plus("0.01"))) {
          throw new ConflictException("Refund all payments before cancelling this order");
        }
      }
      const result = await tx.order.update({ where: { id }, data: { status } });
      if (shouldReverseStock) await reverseOrderStock(tx, order, context.userId);
      if ((status === "COMPLETED" || status === "CANCELLED") && order.tableId) {
        await recomputeTableStatus(tx, order.tableId);
      }
      return result;
    });

    await this.audit.record("STATUS", "Order", id, { status, reason }, context);
    socket.io?.to(`branch:${order.branchId}`).emit("order:updated", updated);
    socket.io?.to(`kitchen:${order.branchId}`).emit("order:updated", updated);
    return updated;
  }

  async updateItemStatus(orderId: string, orderItemId: string, status: string, context: AuditContext = {}) {
    if (!isOrderItemStatus(status)) throw new BadRequestException("Invalid order item status");

    const item = await this.prisma.orderItem.findUnique({ where: { id: orderItemId }, include: { order: true } });
    if (!item || item.orderId !== orderId) {
      throw new NotFoundException(`Order item ${orderItemId} not found in order ${orderId}`);
    }

    const updated = await this.prisma.orderItem.update({ where: { id: item.id }, data: { status } });
    await this.audit.record(
      "STATUS",
      "OrderItem",
      updated.id,
      { orderId, status, previousStatus: item.status },
      context
    );

    const branchId = item.order.branchId;
    if (branchId) {
      const payload = { id: orderId, status: item.order.status, itemId: updated.id, itemStatus: updated.status };
      socket.io?.to(`branch:${branchId}`).emit("order:updated", payload);
      socket.io?.to(`kitchen:${branchId}`).emit("order:updated", payload);
      socket.io?.to(`kitchen:${branchId}`).emit("item:updated", payload);
    }
    return updated;
  }

  cancel(id: string, context: AuditContext = {}) {
    return this.updateStatus(id, "CANCELLED", "Cancelled by user", context, { allowCancelled: true });
  }

  async listOrdersByTables(tableIds: string[], user?: AuthenticatedUser) {
    if (tableIds.length === 0) return [];
    const branchId = scopedBranchId(user);
    const orders = await this.prisma.order.findMany({
      where: {
        tableId: { in: tableIds },
        ...(branchId ? { branchId } : {}),
        deletedAt: null,
        status: { in: [...ACTIVE_ORDER_STATUSES] },
      },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        type: true,
        total: true,
        tableId: true,
        createdAt: true,
        _count: { select: { items: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return orders.map(({ _count, ...order }) => ({ ...order, itemCount: _count.items }));
  }

  async linkTable(orderId: string, input: LinkTableInput, context: AuditContext = {}) {
    const result = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, deletedAt: null } });
      if (!order) throw new NotFoundException(`Order ${orderId} not found`);

      const table = await tx.diningTable.findUnique({ where: { id: input.tableId }, include: { floor: true } });
      if (!table) throw new NotFoundException(`Dining table ${input.tableId} not found`);
      if (table.floor.branchId !== order.branchId) throw new BadRequestException("Order and table must belong to the same branch");

      const previousTableId = order.tableId;
      const updated = await tx.order.update({ where: { id: orderId }, data: { tableId: input.tableId } });
      if (previousTableId && previousTableId !== input.tableId) await recomputeTableStatus(tx, previousTableId);
      await recomputeTableStatus(tx, input.tableId);
      return { updated, previousTableId };
    });

    await this.audit.record("UPDATE", "Order", orderId, { tableId: input.tableId, previousTableId: result.previousTableId }, context);
    socket.io?.to(`branch:${result.updated.branchId}`).emit("order:updated", result.updated);
    return result.updated;
  }

  async unlinkTable(orderId: string, context: AuditContext = {}) {
    const result = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, deletedAt: null } });
      if (!order) throw new NotFoundException(`Order ${orderId} not found`);
      if (!order.tableId) return order;

      const previousTableId = order.tableId;
      const updated = await tx.order.update({ where: { id: orderId }, data: { tableId: null } });
      await recomputeTableStatus(tx, previousTableId);
      return updated;
    });

    await this.audit.record("UPDATE", "Order", orderId, { tableId: null }, context);
    socket.io?.to(`branch:${result.branchId}`).emit("order:updated", result);
    return result;
  }

  async transferTable(orderId: string, toTableId: string, context: AuditContext = {}) {
    return this.linkTable(orderId, { tableId: toTableId }, context);
  }

  async createSplits(orderId: string, input: CreateSplitsInput, context: AuditContext = {}) {
    const order = await this.prisma.order.findFirst({ where: { id: orderId, deletedAt: null } });
    if (!order) throw new NotFoundException(`Order ${orderId} not found`);
    if (order.status === "COMPLETED" || order.status === "CANCELLED") {
      throw new BadRequestException("Cannot create split plans for a settled or cancelled order");
    }
    const existingPayments = await this.prisma.payment.count({ where: { orderId } });
    if (existingPayments > 0) {
      throw new BadRequestException("Order already has payments; cannot create a new split plan");
    }

    const totalMinor = toMinor(order.total);
    if (totalMinor <= 0) throw new BadRequestException("Order total must be greater than zero");

    let allocations: number[];
    if (input.mode === "EQUAL") {
      allocations = splitEvenly(totalMinor, input.splits.length);
    } else if (input.mode === "PERCENTAGE") {
      allocations = splitByPercentages(totalMinor, input.splits.map((split) => split.percentage ?? 0));
    } else {
      allocations = input.splits.map((split) => split.amountMinor ?? 0);
      if (!validateCustomAmounts(totalMinor, allocations)) {
        throw new BadRequestException("Custom split amounts must add up to the order total");
      }
    }

    const now = new Date().toISOString();
    const splits: Split[] = input.splits.map((split, index) => ({
      id: randomUUID(),
      label: split.label ?? null,
      amountMinor: allocations[index] ?? 0,
      percentage: input.mode === "PERCENTAGE" ? split.percentage ?? null : null,
      settled: false,
      method: null,
      reference: null,
      settledAt: null,
    }));
    const plan: SplitPlan = { orderId, totalMinor, splits, createdAt: now, updatedAt: now };
    const key = splitSettingKey(orderId);
    const value = serializeSplitPlan(plan);
    await this.prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } });

    await this.audit.record("CREATE", "OrderSplit", orderId, { mode: input.mode, splits }, context);
    return plan;
  }

  async getSplits(orderId: string) {
    const order = await this.prisma.order.findFirst({ where: { id: orderId, deletedAt: null } });
    if (!order) throw new NotFoundException(`Order ${orderId} not found`);

    const setting = await this.prisma.setting.findUnique({ where: { key: splitSettingKey(orderId) } });
    const plan = parseSplitPlan(setting?.value);
    if (plan) return plan;

    const emptyTimestamp = new Date(0).toISOString();
    return {
      orderId,
      totalMinor: toMinor(order.total),
      splits: [],
      createdAt: emptyTimestamp,
      updatedAt: emptyTimestamp,
    } satisfies SplitPlan;
  }

  async settleSplit(
    orderId: string,
    splitId: string,
    input: SettleSplitInput,
    context: AuditContext = {},
    idempotencyKey?: string
  ) {
    // A deterministic key protects clients that do not send Idempotency-Key
    // (the existing split UI does not) from double-settling a split.
    const scope = "orders.settleSplit";
    let splitAudit: { splitId: string; amountMinor: number; method: string; reference?: string | null } | null = null;
    const result = await this.idempotency.run(
      scope,
      idempotencyKey ?? `${orderId}:${splitId}`,
      { orderId, splitId, input },
      async () => {
        const { plan: updatedPlan, settled } = await this.prisma.$transaction(async (tx) => {
          const key = splitSettingKey(orderId);
          const setting = await tx.setting.findUnique({ where: { key } });
          const plan = parseSplitPlan(setting?.value);
          if (!plan || !setting) throw new NotFoundException(`No split plan found for order ${orderId}`);

          const index = plan.splits.findIndex((split) => split.id === splitId);
          if (index < 0) throw new NotFoundException(`Split ${splitId} not found`);
          if (plan.splits[index].settled) throw new BadRequestException("Split is already settled");

          const order = await tx.order.findFirst({ where: { id: orderId, deletedAt: null } });
          if (!order) throw new NotFoundException(`Order ${orderId} not found`);
          if (order.status === "CANCELLED" || order.status === "COMPLETED") {
            throw new BadRequestException("Cannot settle splits for a completed or cancelled order");
          }

          const currentTotalMinor = toMinor(order.total);
          if (currentTotalMinor !== plan.totalMinor) {
            throw new BadRequestException("Order total changed since splits were created; recreate the split plan");
          }
          const alreadySettledMinor = plan.splits
            .filter((split) => split.settled)
            .reduce((sum, split) => sum + split.amountMinor, 0);
          if (alreadySettledMinor + plan.splits[index].amountMinor > plan.totalMinor) {
            throw new BadRequestException("Settled split amounts exceed the order total");
          }

          const updatedAt = new Date().toISOString();
          const settledSplit: Split = {
            ...plan.splits[index],
            settled: true,
            method: input.method,
            reference: input.reference ?? null,
            settledAt: updatedAt,
          };
          const nextPlan: SplitPlan = {
            ...plan,
            splits: plan.splits.map((split, position) => (position === index ? settledSplit : split)),
            updatedAt,
          };

          // Optimistic concurrency guard: two simultaneous settles cannot both
          // claim the same split or write conflicting plans.
          const claimed = await tx.setting.updateMany({
            where: { key, value: setting.value },
            data: { value: serializeSplitPlan(nextPlan) },
          });
          if (claimed.count !== 1) throw new RetryableRequestException("Split plan changed concurrently; retry the request");

          const amount = D(settledSplit.amountMinor).dividedBy(100);
          if (amount.gt(0)) {
            await tx.payment.create({
              data: {
                orderId,
                method: input.method,
                amount: str(amount),
                reference: input.reference ? `split:${splitId} | ${input.reference}` : `split:${splitId}`,
                status: "SUCCESS",
              },
            });
          }

          if (nextPlan.splits.every((split) => split.settled)) {
            const settledMinor = nextPlan.splits.reduce((sum, split) => sum + split.amountMinor, 0);
            if (settledMinor !== plan.totalMinor) {
              throw new BadRequestException("Split amounts do not add up to the order total");
            }
            await tx.order.update({ where: { id: orderId }, data: { status: "COMPLETED" } });
            await recomputeTableStatus(tx, order.tableId);
            await ensureInvoiceForOrder(tx, orderId);
          }
          return { plan: nextPlan, settled: settledSplit };
        });
        splitAudit = {
          splitId,
          amountMinor: settled.amountMinor,
          method: input.method,
          reference: input.reference,
        };
        return updatedPlan;
      }
    );
    if (!result.replayed && splitAudit) {
      await this.audit.record("UPDATE", "OrderSplit", orderId, splitAudit, context);
      const order = await this.prisma.order.findUnique({ where: { id: orderId } });
      if (order?.branchId) {
        socket.io?.to(`branch:${order.branchId}`).emit("order:updated", { id: order.id, status: order.status });
      }
    }
    return result.value;
  }
}
