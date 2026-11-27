import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { scopedBranchId } from "../common/branch-scope";
import { assertEnterprisePermission } from "./enterprise-authorization";
import type { EnterpriseContext } from "./enterprise.context";
import { requireDescriptor } from "./enterprise.context";
import {
  ENTERPRISE_FINANCE_WORKFLOWS,
  enterpriseKeysForWorkflows,
  type EnterpriseDescriptor,
} from "./enterprise.registry";
import type { EnterpriseReportQuery } from "./enterprise.schemas";

type Row = Record<string, unknown>;
type Summary = Record<string, number | string | null>;

export interface EnterpriseReport {
  reportKey: string;
  period: { from: string | null; to: string | null };
  branchId: string | null;
  rows: Row[];
  summary: Summary;
}

function num(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parseDetails(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "string") return {};
  try {
    return asRecord(JSON.parse(value));
  } catch {
    return {};
  }
}

function dateRange(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: new Date(from) } : {}),
    ...(to ? { lte: new Date(to) } : {}),
  };
}

function filterByCategory(rows: Row[], category?: string): Row[] {
  if (!category) return rows;
  const needle = category.toLowerCase();
  return rows.filter((row) =>
    ["category", "status", "type", "source", "action", "label", "name", "method"].some((field) => {
      const value = row[field];
      return typeof value === "string" && value.toLowerCase().includes(needle);
    }),
  );
}

function matchesAuditKind(kind: string, action: string): boolean {
  const lower = action.toLowerCase();
  switch (kind) {
    case "audit-create":
      return lower.endsWith(".create");
    case "audit-update":
      return lower.endsWith(".update");
    case "audit-delete":
      return lower.endsWith(".delete") || lower.includes("archive");
    case "audit-restore":
      return lower.endsWith(".restore");
    case "audit-login":
      return /(?:login|logout|refresh|session)/.test(lower);
    case "audit-access":
      return /(?:denied|forbidden|permission|access|role)/.test(lower);
    case "audit-approval":
      return /approval|approve|reject/.test(lower);
    case "audit-financial":
      return /(?:payment|refund|expense|cash|invoice|credit|dayclosing|financial)/.test(lower);
    case "audit-inventory":
      return /(?:inventory|stock|waste|batch|transfer)/.test(lower);
    case "audit-config":
      return /(?:setting|theme|localization|config|branch|enterprise\.)/.test(lower);
    case "audit-security":
      return /(?:auth|login|denied|security|forbidden|permission)/.test(lower);
    case "audit-export":
      return /(?:export|report)/.test(lower);
    case "employee-activity":
      return lower.startsWith("enterprise.") || /(?:order|shift|attendance|auth)/.test(lower);
    case "compliance":
      return true;
    default:
      return false;
  }
}

@Injectable()
export class EnterpriseReportsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService
  ) {}

  async generate(
    context: EnterpriseContext,
    key: string,
    query: EnterpriseReportQuery
  ): Promise<EnterpriseReport> {
    const descriptor = requireDescriptor(key, "report");
    await assertEnterprisePermission(this.prisma, context, descriptor);
    const branchId = scopedBranchId(context.user, query.branchId) ?? null;
    const from = query.from ? new Date(query.from).toISOString() : null;
    const to = query.to ? new Date(query.to).toISOString() : null;
    const range = dateRange(query.from, query.to);

    const result = await this.compute(descriptor, branchId, range, query.category);
    const report: EnterpriseReport = {
      reportKey: key,
      period: { from, to },
      branchId,
      rows: result.rows,
      summary: result.summary,
    };
    await this.audit.record(
      `enterprise.${key}.report.export`,
      key,
      null,
      {
        ...this.auditDetails(context, descriptor, null, `enterprise.${key}.report.export`, branchId),
        rows: result.rows.length,
      },
      { userId: context.user.id, ip: context.ip, userAgent: context.device },
      { before: null, after: { rows: result.rows.length, summary: result.summary } }
    );
    return report;
  }

  private auditDetails(
    context: EnterpriseContext,
    descriptor: EnterpriseDescriptor,
    entityId: string | null,
    action: string,
    branchId: string | null
  ): Row {
    return {
      module: "enterprise",
      page: descriptor.section,
      entity: descriptor.key,
      entityId,
      action,
      branchId,
      reason: context.reason,
      requestId: context.requestId,
      device: context.device,
      timestamp: new Date().toISOString(),
    };
  }

  private async compute(
    descriptor: EnterpriseDescriptor,
    branchId: string | null,
    range: Prisma.DateTimeFilter | undefined,
    category?: string
  ): Promise<{ rows: Row[]; summary: Summary }> {
    const kind = descriptor.reportKind ?? "";
    let result: { rows: Row[]; summary: Summary };

    switch (kind) {
      case "branch-performance":
      case "branch-comparison":
      case "consolidated":
      case "order-tracking":
        result = await this.branchOrders(branchId, range);
        break;
      case "takeaway":
        result = await this.orders(branchId, range, ["TAKEAWAY", "PICKUP", "COUNTER"]);
        break;
      case "delivery":
        result = await this.orders(branchId, range, ["DELIVERY", "ONLINE"]);
        break;
      case "returns":
        result = await this.refunds(branchId, range);
        break;
      case "payments":
        result = await this.payments(branchId, range);
        break;
      case "reconciliation":
        result = await this.reconciliation(branchId, range);
        break;
      case "financial":
      case "financial-dashboard":
      case "profit-loss":
      case "profitability":
        result = await this.finance(branchId, range);
        break;
      case "cost":
        result = await this.costs(branchId, range);
        break;
      case "accounts-payable":
        result = await this.financeByWorkflow(branchId, range, ["expense", "supplierPayment"]);
        break;
      case "accounts-receivable":
        result = await this.financeByWorkflow(branchId, range, ["creditNote", "dayClosing", "dailyClosing"]);
        break;
      case "menu-engineering":
        result = await this.menuEngineering(branchId, range);
        break;
      case "prep-timing":
      case "kitchen-performance":
      case "kitchen":
        result = await this.kitchen(branchId, range);
        break;
      case "inventory":
      case "inventory-valuation":
        result = await this.inventory(branchId, range);
        break;
      case "purchase":
        result = await this.purchases(branchId, range);
        break;
      case "customer":
      case "customer-segmentation":
        result = await this.customers(branchId, range);
        break;
      case "staff":
      case "staff-performance":
        result = await this.staff(branchId, range);
        break;
      case "tax":
        result = await this.invoices(branchId, range);
        break;
      case "low-stock-automation":
        result = await this.workflowRuns(branchId, range, "LOW_STOCK");
        break;
      case "expiry-automation":
        result = await this.workflowRuns(branchId, range, "EXPIRY_SOON");
        break;
      case "escalation-automation":
        result = await this.workflowRuns(branchId, range, "KITCHEN_DELAY");
        break;
      case "compliance":
      case "employee-activity":
      case "audit-create":
      case "audit-update":
      case "audit-delete":
      case "audit-restore":
      case "audit-login":
      case "audit-access":
      case "audit-approval":
      case "audit-financial":
      case "audit-inventory":
      case "audit-config":
      case "audit-security":
      case "audit-export":
        result = await this.auditRows(kind, branchId, range);
        break;
      default:
        result = await this.enterpriseRecords(descriptor.key, branchId, range);
    }
    return { rows: filterByCategory(result.rows, category), summary: result.summary };
  }

  private orderWhere(branchId: string | null, range?: Prisma.DateTimeFilter, types?: string[]): Prisma.OrderWhereInput {
    return {
      deletedAt: null,
      ...(branchId ? { branchId } : {}),
      ...(range ? { createdAt: range } : {}),
      ...(types ? { type: { in: types } } : {}),
    };
  }

  private async orders(branchId: string | null, range?: Prisma.DateTimeFilter, types?: string[]) {
    const orders = await this.prisma.order.findMany({
      where: this.orderWhere(branchId, range, types),
      include: { branch: true, items: true, payments: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    const rows: Row[] = orders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      branchId: order.branchId,
      branchName: order.branch?.name ?? null,
      status: order.status,
      type: order.type,
      itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
      orderTotal: round(num(order.total)),
      paidTotal: round(order.payments.filter((payment) => payment.status === "SUCCESS").reduce((sum, payment) => sum + num(payment.amount), 0)),
      createdAt: order.createdAt.toISOString(),
    }));
    const revenue = rows.reduce((sum, row) => sum + num(row.paidTotal), 0);
    return {
      rows,
      summary: {
        orders: rows.length,
        revenue: round(revenue),
        orderTotal: round(rows.reduce((sum, row) => sum + num(row.orderTotal), 0)),
        averageOrderValue: rows.length ? round(revenue / rows.length) : 0,
      } satisfies Summary,
    };
  }

  private async branchOrders(branchId: string | null, range?: Prisma.DateTimeFilter) {
    const result = await this.orders(branchId, range);
    const groups = new Map<string, { branchId: string; orders: number; revenue: number; orderTotal: number }>();
    for (const row of result.rows) {
      const id = String(row.branchId);
      const current = groups.get(id) ?? { branchId: id, orders: 0, revenue: 0, orderTotal: 0 };
      current.orders += 1;
      current.revenue += num(row.paidTotal);
      current.orderTotal += num(row.orderTotal);
      groups.set(id, current);
    }
    const rows: Row[] = [...groups.values()].map((group) => ({
      ...group,
      revenue: round(group.revenue),
      orderTotal: round(group.orderTotal),
      averageOrderValue: group.orders ? round(group.revenue / group.orders) : 0,
      source: "Order",
    }));
    return {
      rows,
      summary: {
        branches: rows.length,
        orders: result.summary.orders,
        revenue: result.summary.revenue,
      } satisfies Summary,
    };
  }

  private async payments(branchId: string | null, range?: Prisma.DateTimeFilter) {
    const payments = await this.prisma.payment.findMany({
      where: {
        status: "SUCCESS",
        ...(range ? { createdAt: range } : {}),
        order: this.orderWhere(branchId),
      },
      include: { order: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    const rows: Row[] = payments.map((payment) => ({
      id: payment.id,
      source: "Payment",
      method: payment.method,
      branchId: payment.order.branchId,
      orderId: payment.orderId,
      amount: round(num(payment.amount)),
      status: payment.status,
      createdAt: payment.createdAt.toISOString(),
    }));
    return {
      rows,
      summary: {
        payments: rows.length,
        total: round(rows.reduce((sum, row) => sum + num(row.amount), 0)),
      } satisfies Summary,
    };
  }

  private async refunds(branchId: string | null, range?: Prisma.DateTimeFilter) {
    // Refund has no Prisma relation to Order in the frozen schema, so resolve
    // the branch scope from real persisted order rows first.
    const orders = await this.prisma.order.findMany({
      where: this.orderWhere(branchId),
      select: { id: true, branchId: true },
      take: 5000,
    });
    const orderBranches = new Map(orders.map((order) => [order.id, order.branchId]));
    const refunds = await this.prisma.refund.findMany({
      where: {
        ...(range ? { createdAt: range } : {}),
        orderId: { in: [...orderBranches.keys()] },
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    const rows: Row[] = refunds.map((refund) => ({
      id: refund.id,
      source: "Refund",
      branchId: orderBranches.get(refund.orderId) ?? null,
      orderId: refund.orderId,
      amount: round(num(refund.amount)),
      reason: refund.reason,
      status: "REFUNDED",
      createdAt: refund.createdAt.toISOString(),
    }));
    return {
      rows,
      summary: {
        refunds: rows.length,
        total: round(rows.reduce((sum, row) => sum + num(row.amount), 0)),
      } satisfies Summary,
    };
  }

  private async reconciliation(branchId: string | null, range?: Prisma.DateTimeFilter) {
    const result = await this.orders(branchId, range);
    const rows = result.rows.filter((row) => Math.abs(num(row.orderTotal) - num(row.paidTotal)) > 0.01);
    return {
      rows: rows.map((row) => ({ ...row, source: "OrderPaymentDifference", difference: round(num(row.orderTotal) - num(row.paidTotal)) })),
      summary: {
        ordersChecked: result.summary.orders,
        mismatches: rows.length,
        difference: round(rows.reduce((sum, row) => sum + num(row.difference ?? 0), 0)),
      } satisfies Summary,
    };
  }

  private async finance(branchId: string | null, range?: Prisma.DateTimeFilter) {
    const [payments, refunds, records] = await Promise.all([
      this.payments(branchId, range),
      this.refunds(branchId, range),
      this.prisma.enterpriseRecord.findMany({
        where: {
          key: { in: enterpriseKeysForWorkflows(...ENTERPRISE_FINANCE_WORKFLOWS) },
          deletedAt: null,
          ...(branchId ? { branchId } : {}),
          ...(range ? { createdAt: range } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
    ]);
    const recordRows: Row[] = records.map((record) => {
      const payload = asRecord(record.payload);
      return {
        id: record.id,
        source: record.key,
        label: record.name,
        branchId: record.branchId,
        status: record.status,
        amount: round(num(payload.amount)),
        reason: typeof payload.reason === "string" ? payload.reason : null,
        createdAt: record.createdAt.toISOString(),
      };
    });
    const expenseTotal = recordRows
      .filter((row) => ["expense", "supplierPayment", "cashMovement"].includes(String(row.source)) && num(row.amount) > 0)
      .reduce((sum, row) => sum + num(row.amount), 0);
    return {
      rows: [...payments.rows, ...refunds.rows, ...recordRows],
      summary: {
        revenue: payments.summary.total,
        refunds: refunds.summary.total,
        recordedExpenses: round(expenseTotal),
        net: round(num(payments.summary.total) - num(refunds.summary.total) - expenseTotal),
        sources: 3,
      } satisfies Summary,
    };
  }

  private async financeByWorkflow(
    branchId: string | null,
    range: Prisma.DateTimeFilter | undefined,
    workflows: string[]
  ) {
    const records = await this.prisma.enterpriseRecord.findMany({
      where: {
        key: { in: enterpriseKeysForWorkflows(...workflows) },
        deletedAt: null,
        ...(branchId ? { branchId } : {}),
        ...(range ? { createdAt: range } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    const rows: Row[] = records
      .filter((record) => workflows.includes(String(asRecord(record.payload).__workflow ?? "")))
      .map((record) => {
        const payload = asRecord(record.payload);
        return {
          id: record.id,
          source: record.key,
          label: record.name,
          branchId: record.branchId,
          status: record.status,
          amount: round(num(payload.amount)),
          category: typeof payload.category === "string" ? payload.category : null,
          reference: typeof payload.reference === "string" ? payload.reference : null,
          createdAt: record.createdAt.toISOString(),
        };
      });
    return {
      rows,
      summary: {
        records: rows.length,
        total: round(rows.reduce((sum, row) => sum + num(row.amount), 0)),
      } satisfies Summary,
    };
  }

  private async enterpriseRecords(key: string, branchId: string | null, range?: Prisma.DateTimeFilter) {
    const records = await this.prisma.enterpriseRecord.findMany({
      where: {
        key,
        deletedAt: null,
        ...(branchId ? { branchId } : {}),
        ...(range ? { createdAt: range } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    return {
      rows: records.map((record) => ({
        id: record.id,
        name: record.name,
        source: record.key,
        branchId: record.branchId,
        status: record.status,
        createdAt: record.createdAt.toISOString(),
      })) as Row[],
      summary: { records: records.length } satisfies Summary,
    };
  }

  private async menuEngineering(branchId: string | null, range?: Prisma.DateTimeFilter) {
    const items = await this.prisma.orderItem.findMany({
      where: { order: this.orderWhere(branchId, range) },
      include: { menuItem: true, order: true },
      take: 2000,
    });
    const groups = new Map<string, { menuItemId: string; name: string; quantity: number; revenue: number; cost: number }>();
    for (const item of items) {
      const current = groups.get(item.menuItemId) ?? {
        menuItemId: item.menuItemId,
        name: item.menuItem?.name ?? item.menuItemId,
        quantity: 0,
        revenue: 0,
        cost: 0,
      };
      current.quantity += item.quantity;
      current.revenue += num(item.total);
      current.cost += num(item.menuItem?.cost) * item.quantity;
      groups.set(item.menuItemId, current);
    }
    const rows: Row[] = [...groups.values()].map((group) => ({
      ...group,
      revenue: round(group.revenue),
      cost: round(group.cost),
      margin: round(group.revenue - group.cost),
      source: "OrderItem",
    }));
    return {
      rows,
      summary: {
        menuItems: rows.length,
        quantity: rows.reduce((sum, row) => sum + num(row.quantity), 0),
        revenue: round(rows.reduce((sum, row) => sum + num(row.revenue), 0)),
      } satisfies Summary,
    };
  }

  private async costs(branchId: string | null, range?: Prisma.DateTimeFilter) {
    const result = await this.menuEngineering(branchId, range);
    return {
      rows: result.rows,
      summary: {
        menuItems: result.summary.menuItems,
        cost: round(result.rows.reduce((sum, row) => sum + num(row.cost), 0)),
        revenue: result.summary.revenue,
      } satisfies Summary,
    };
  }

  private async kitchen(branchId: string | null, range?: Prisma.DateTimeFilter) {
    const tickets = await this.prisma.kitchenTicket.findMany({
      where: {
        ...(range ? { createdAt: range } : {}),
        order: this.orderWhere(branchId),
      },
      include: { order: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    const rows: Row[] = tickets.map((ticket) => ({
      id: ticket.id,
      orderId: ticket.orderId,
      branchId: ticket.order.branchId,
      station: ticket.station,
      status: ticket.status,
      priority: ticket.priority,
      prepMinutes:
        ticket.startedAt && ticket.readyAt
          ? round((ticket.readyAt.getTime() - ticket.startedAt.getTime()) / 60000)
          : null,
      createdAt: ticket.createdAt.toISOString(),
    }));
    const measured = rows.filter((row) => row.prepMinutes !== null);
    return {
      rows,
      summary: {
        tickets: rows.length,
        completed: rows.filter((row) => row.status === "COMPLETED").length,
        averagePrepMinutes: measured.length
          ? round(measured.reduce((sum, row) => sum + num(row.prepMinutes), 0) / measured.length)
          : 0,
      } satisfies Summary,
    };
  }

  private async inventory(branchId: string | null, range?: Prisma.DateTimeFilter) {
    const [rowsOnHand, adjustments, waste, batches] = await Promise.all([
      this.prisma.inventory.findMany({
        where: { ...(branchId ? { branchId } : {}) },
        include: { ingredient: true, branch: true },
        take: 500,
      }),
      this.prisma.stockAdjustment.findMany({
        where: {
          ...(branchId ? { branchId } : {}),
          ...(range ? { createdAt: range } : {}),
        },
        take: 2000,
      }),
      this.prisma.wasteRecord.findMany({
        where: {
          ...(branchId ? { branchId } : {}),
          ...(range ? { createdAt: range } : {}),
        },
        take: 2000,
      }),
      this.prisma.ingredientBatch.findMany({
        where: {
          ...(branchId ? { branchId } : {}),
          ...(range ? { createdAt: range } : {}),
        },
        take: 2000,
      }),
    ]);
    const groups = new Map<string, Row>();
    for (const row of rowsOnHand) {
      groups.set(`${row.branchId}|${row.ingredientId}`, {
        branchId: row.branchId,
        branchName: row.branch?.name ?? null,
        ingredientId: row.ingredientId,
        name: row.ingredient.name,
        unit: row.ingredient.unit,
        quantity: round(num(row.quantity)),
        minStock: round(num(row.ingredient.minStock)),
        unitCost: round(num(row.ingredient.costPerUnit)),
        adjustments: 0,
        waste: 0,
        batches: 0,
        valuation: round(num(row.quantity) * num(row.ingredient.costPerUnit)),
        source: "Inventory",
      });
    }
    for (const adjustment of adjustments) {
      const key = `${adjustment.branchId}|${adjustment.ingredientId}`;
      const group = groups.get(key);
      if (group) group.adjustments = round(num(group.adjustments) + num(adjustment.quantity));
    }
    for (const wasteRow of waste) {
      const key = `${wasteRow.branchId}|${wasteRow.ingredientId}`;
      const group = groups.get(key);
      if (group) group.waste = round(num(group.waste) + num(wasteRow.quantity));
    }
    for (const batch of batches) {
      const key = `${batch.branchId}|${batch.ingredientId}`;
      const group = groups.get(key);
      if (group) group.batches = num(group.batches) + 1;
    }
    const rows = [...groups.values()];
    return {
      rows,
      summary: {
        ingredients: rows.length,
        unitsOnHand: round(rows.reduce((sum, row) => sum + num(row.quantity), 0)),
        stockValue: round(rows.reduce((sum, row) => sum + num(row.valuation), 0)),
        adjustmentUnits: round(rows.reduce((sum, row) => sum + num(row.adjustments), 0)),
        wasteUnits: round(rows.reduce((sum, row) => sum + num(row.waste), 0)),
      } satisfies Summary,
    };
  }

  private async purchases(branchId: string | null, range?: Prisma.DateTimeFilter) {
    const orders = await this.prisma.purchaseOrder.findMany({
      where: {
        ...(branchId ? { branchId } : {}),
        ...(range ? { createdAt: range } : {}),
      },
      include: { supplier: true, items: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    const rows: Row[] = orders.map((order) => ({
      id: order.id,
      branchId: order.branchId,
      supplierId: order.supplierId,
      supplierName: order.supplier.name,
      status: order.status,
      total: round(num(order.total)),
      receivedValue: round(order.items.reduce((sum, item) => sum + num(item.unitCost) * num(item.receivedQty), 0)),
      createdAt: order.createdAt.toISOString(),
    }));
    return {
      rows,
      summary: {
        purchaseOrders: rows.length,
        total: round(rows.reduce((sum, row) => sum + num(row.total), 0)),
        received: round(rows.reduce((sum, row) => sum + num(row.receivedValue), 0)),
      } satisfies Summary,
    };
  }

  private async customers(branchId: string | null, range?: Prisma.DateTimeFilter) {
    const [customers, loyalty, feedback] = await Promise.all([
      this.prisma.customer.findMany({
        where: { deletedAt: null },
        include: { orders: { where: this.orderWhere(branchId, range) } },
        take: 500,
      }),
      this.prisma.loyaltyTransaction.findMany({
        where: { ...(range ? { createdAt: range } : {}) },
        take: 2000,
      }),
      this.prisma.feedback.findMany({
        where: { ...(range ? { createdAt: range } : {}) },
        take: 2000,
      }),
    ]);
    const rows: Row[] = customers.map((customer) => ({
      id: customer.id,
      name: customer.name,
      status: customer.orders.length ? "ACTIVE_CUSTOMER" : "NO_ORDERS",
      orders: customer.orders.length,
      spend: round(customer.orders.reduce((sum, order) => sum + num(order.total), 0)),
      points: round(num(customer.loyaltyPoints)),
      earnedPoints: round(loyalty.filter((entry) => entry.customerId === customer.id && entry.type === "EARN").reduce((sum, entry) => sum + num(entry.points), 0)),
      feedback: feedback.filter((entry) => entry.customerId === customer.id).length,
    }));
    return {
      rows,
      summary: {
        customers: rows.length,
        activeCustomers: rows.filter((row) => num(row.orders) > 0).length,
        spend: round(rows.reduce((sum, row) => sum + num(row.spend), 0)),
      } satisfies Summary,
    };
  }

  private async staff(branchId: string | null, range?: Prisma.DateTimeFilter) {
    const users = await this.prisma.user.findMany({
      where: {
        active: true,
        deletedAt: null,
        ...(branchId ? { branchId } : {}),
      },
      include: {
        role: true,
        shifts: { where: { ...(range ? { startTime: range } : {}) } },
        attendance: { where: { ...(range ? { date: range } : {}) } },
        orders: { where: this.orderWhere(branchId, range) },
      },
      take: 500,
    });
    const rows: Row[] = users.map((user) => ({
      id: user.id,
      name: user.name,
      status: user.active ? "ACTIVE" : "INACTIVE",
      role: user.role?.name ?? null,
      branchId: user.branchId,
      shifts: user.shifts.length,
      attendance: user.attendance.length,
      orders: user.orders.length,
      sales: round(user.orders.reduce((sum, order) => sum + num(order.total), 0)),
    }));
    return {
      rows,
      summary: {
        staff: rows.length,
        shifts: rows.reduce((sum, row) => sum + num(row.shifts), 0),
        sales: round(rows.reduce((sum, row) => sum + num(row.sales), 0)),
      } satisfies Summary,
    };
  }

  private async invoices(branchId: string | null, range?: Prisma.DateTimeFilter) {
    const invoices = await this.prisma.invoice.findMany({
      where: {
        ...(range ? { createdAt: range } : {}),
        order: this.orderWhere(branchId),
      },
      include: { order: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    const rows: Row[] = invoices.map((invoice) => ({
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      branchId: invoice.order.branchId,
      orderId: invoice.orderId,
      total: round(num(invoice.total)),
      cgst: round(num(invoice.cgst)),
      sgst: round(num(invoice.sgst)),
      igst: round(num(invoice.igst)),
      tax: round(num(invoice.cgst) + num(invoice.sgst) + num(invoice.igst)),
      createdAt: invoice.createdAt.toISOString(),
    }));
    return {
      rows,
      summary: {
        invoices: rows.length,
        taxableValue: round(rows.reduce((sum, row) => sum + num(row.total), 0)),
        tax: round(rows.reduce((sum, row) => sum + num(row.tax), 0)),
      } satisfies Summary,
    };
  }

  private async workflowRuns(branchId: string | null, range?: Prisma.DateTimeFilter, detailFilter?: string) {
    const runs = await this.prisma.workflowRun.findMany({
      where: {
        ...(branchId ? { branchId } : {}),
        ...(range ? { createdAt: range } : {}),
        ...(detailFilter ? { details: { contains: detailFilter } } : {}),
      },
      include: { rule: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    const rows: Row[] = runs.map((run) => ({
      id: run.id,
      ruleId: run.ruleId,
      ruleName: run.rule.name,
      branchId: run.branchId,
      status: run.status,
      matched: run.matched,
      trigger: run.rule.trigger,
      createdAt: run.createdAt.toISOString(),
      finishedAt: run.finishedAt?.toISOString() ?? null,
    }));
    return {
      rows,
      summary: {
        runs: rows.length,
        successful: rows.filter((row) => row.status === "SUCCESS").length,
        failed: rows.filter((row) => row.status === "FAILED").length,
        matched: rows.reduce((sum, row) => sum + num(row.matched), 0),
      } satisfies Summary,
    };
  }

  private async auditRows(kind: string, branchId: string | null, range?: Prisma.DateTimeFilter) {
    const logs = await this.prisma.auditLog.findMany({
      where: { ...(range ? { createdAt: range } : {}) },
      orderBy: { createdAt: "desc" },
      take: 1000,
    });
    const rows: Row[] = [];
    for (const log of logs) {
      if (!matchesAuditKind(kind, log.action)) continue;
      const details = parseDetails(log.details);
      const eventBranch = typeof details.branchId === "string" ? details.branchId : null;
      if (branchId && eventBranch !== branchId) continue;
      rows.push({
        id: log.id,
        userId: log.userId,
        source: "AuditLog",
        action: log.action,
        entity: log.entity,
        entityId: log.entityId,
        branchId: eventBranch,
        status: typeof details.status === "string" ? details.status : "RECORDED",
        reason: typeof details.reason === "string" ? details.reason : null,
        createdAt: log.createdAt.toISOString(),
      });
    }
    return {
      rows,
      summary: {
        events: rows.length,
        actors: new Set(rows.map((row) => row.userId).filter(Boolean)).size,
      } satisfies Summary,
    };
  }
}
