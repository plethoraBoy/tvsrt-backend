import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { translate, type Locale } from "../common/i18n";
import { D, str, type Numeric } from "../common/money";
import { buildReorderAlerts } from "../inventory/reorder-alerts";
import { customerLifetimeValue, retentionByMonth, wastageAnalytics } from "./analytics-values";
import { buildCsvWithBom, type CsvCell } from "./csv";
import { renderReportFile, type ReportFile } from "./exports";
import {
  isReportExportFormat,
  parseReportFilters,
  type ReportDefaultRange,
  type ReportFilters,
  type ReportFormat,
  type ReportQuery,
} from "./filters";
import type {
  AnalyticsReport,
  BusinessSummaryReport,
  BusinessSummarySales,
  DashboardReport,
  PagedEnvelope,
  SalesReport,
} from "./reports.types";
import {
  attendanceHoursBetween,
  daysInMonth,
  localDateKey,
  metricChange,
  money,
  proratedSalary,
  shiftPeriod,
  utcDateKey,
  type ShiftedPeriod,
} from "./summary-helpers";

/** Explicit whitelist: staff reports must never expose passwordHash or refresh tokens. */
const STAFF_REPORT_SELECT = {
  id: true,
  name: true,
  email: true,
  active: true,
  createdAt: true,
  role: { select: { name: true } },
  branch: { select: { name: true } },
} satisfies Prisma.UserSelect;

interface OrderWhere {
  status: { not: string };
  branchId?: string;
  items?: { some: { menuItem: { categoryId: string } } };
  createdAt?: { gte: Date; lte: Date };
  OR?: Array<{
    orderNumber?: { contains: string };
    customer?: { name: { contains: string } };
    branch?: { name: { contains: string } };
    table?: { number: { contains: string } };
    items?: { some: { menuItem: { name?: { contains: string }; nameTa?: { contains: string } } } };
  }>;
}

interface InventoryWhere {
  branchId?: string;
  updatedAt?: { gte: Date; lte: Date };
  ingredient?: { recipeItems: { some: { recipe: { menuItem: { categoryId: string } } } } };
}

type Money = ReturnType<typeof D>;

const PENDING_STATUSES = new Set(["PENDING", "ACCEPTED", "PREPARING"]);
const COMPLETED_STATUSES = new Set(["COMPLETED", "READY", "SERVED"]);

@Injectable()
export class ReportsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private filters(
    query: ReportQuery,
    defaultRange: ReportDefaultRange,
    defaultFormat: ReportFormat = "json"
  ): ReportFilters {
    try {
      return parseReportFilters(query, { defaultRange, defaultFormat });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "report.invalidQuery";
      throw new BadRequestException(message);
    }
  }

  private async exportFile(
    baseName: string,
    filters: ReportFilters,
    rows: () => Promise<CsvCell[][]>
  ): Promise<ReportFile> {
    if (!isReportExportFormat(filters.format)) throw new BadRequestException("report.invalidExportFormat");
    return renderReportFile(baseName, filters.format, await rows(), filters.locale);
  }

  private dateWhere(filters: ReportFilters): { gte: Date; lte: Date } | undefined {
    if (!filters.from && !filters.to) return undefined;
    return {
      gte: filters.from ?? new Date(0),
      lte: filters.to ?? new Date(8640000000000000),
    };
  }

  private orderWhere(filters: ReportFilters, withDate = true): OrderWhere {
    const where: OrderWhere = { status: { not: "CANCELLED" } };
    if (filters.branchId) where.branchId = filters.branchId;
    if (filters.categoryId) where.items = { some: { menuItem: { categoryId: filters.categoryId } } };
    const date = withDate ? this.dateWhere(filters) : undefined;
    if (date) where.createdAt = date;
    if (filters.search) {
      const search = filters.search;
      where.OR = [
        { orderNumber: { contains: search } },
        { customer: { name: { contains: search } } },
        { branch: { name: { contains: search } } },
        { table: { number: { contains: search } } },
        { items: { some: { menuItem: { name: { contains: search } } } } },
        { items: { some: { menuItem: { nameTa: { contains: search } } } } },
      ];
    }
    return where;
  }

  private inventoryWhere(filters: ReportFilters): InventoryWhere {
    const where: InventoryWhere = {};
    if (filters.branchId) where.branchId = filters.branchId;
    const date = this.dateWhere(filters);
    if (date) where.updatedAt = date;
    if (filters.categoryId) {
      where.ingredient = {
        recipeItems: { some: { recipe: { menuItem: { categoryId: filters.categoryId } } } },
      };
    }
    return where;
  }

  private orderInclude() {
    return {
      branch: true,
      items: { include: { menuItem: { include: { category: true } } } },
    };
  }

  private itemMatchesCategory(item: { menuItem?: { categoryId?: string } | null }, categoryId?: string): boolean {
    return !categoryId || item.menuItem?.categoryId === categoryId;
  }

  async sales(query: ReportQuery): Promise<SalesReport | ReportFile> {
    const filters = this.filters(query, "last30Days");
    if (isReportExportFormat(filters.format)) return this.exportFile("sales-report", filters, () => this.salesRows(filters));
    return this.salesSummary(filters);
  }

  async salesSummary(filters: ReportFilters): Promise<SalesReport> {
    const orders = await this.prisma.order.findMany({
      where: this.orderWhere(filters),
      include: this.orderInclude(),
      orderBy: { createdAt: "asc" },
    });
    const totalSales = orders.reduce((sum, order) => sum.plus(order.total), D(0));
    const byDay: Record<string, number> = {};
    const itemMap = new Map<string, { name: string; qty: number; revenue: number }>();

    for (const order of orders) {
      const day = order.createdAt.toISOString().slice(0, 10);
      byDay[day] = (byDay[day] ?? 0) + D(order.total).toNumber();
      for (const item of order.items) {
        if (!this.itemMatchesCategory(item, filters.categoryId)) continue;
        const entry = itemMap.get(item.menuItemId) ?? {
          name: item.menuItem?.nameTa || item.menuItem?.name || item.menuItemId,
          qty: 0,
          revenue: 0,
        };
        entry.qty += item.quantity;
        entry.revenue += D(item.total).toNumber();
        itemMap.set(item.menuItemId, entry);
      }
    }

    const paymentDate = this.dateWhere(filters);
    const payments = await this.prisma.payment.findMany({
      where: {
        ...(paymentDate ? { createdAt: paymentDate } : {}),
        order: this.orderWhere(filters, false),
      },
    });
    const paymentBreakdown: Record<string, number> = {};
    for (const payment of payments) {
      paymentBreakdown[payment.method] = (paymentBreakdown[payment.method] ?? 0) + D(payment.amount).toNumber();
    }

    const count = orders.length;
    return {
      totalSales: totalSales.toNumber(),
      totalOrders: count,
      avgOrderValue: count ? totalSales.dividedBy(count).toNumber() : 0,
      byDay,
      topItems: [...itemMap.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10),
      paymentBreakdown,
    };
  }

  async salesPaged(query: ReportQuery): Promise<PagedEnvelope<unknown>> {
    const filters = this.filters(query, "last30Days");
    const where = this.orderWhere(filters);
    const skip = (filters.page - 1) * filters.pageSize;
    const orderBy = { [filters.sortBy]: filters.sortDir } as const;
    const [data, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        include: { branch: true, customer: true, table: true, items: this.orderInclude().items },
        orderBy,
        skip,
        take: filters.pageSize,
      }),
      this.prisma.order.count({ where }),
    ]);
    return {
      data,
      page: filters.page,
      pageSize: filters.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.pageSize)),
    };
  }

  async salesExport(query: ReportQuery): Promise<string> {
    return this.salesCsv(this.filters(query, "last30Days"));
  }

  async salesExportFile(query: ReportQuery): Promise<ReportFile> {
    const filters = this.filters(query, "last30Days", "csv");
    return this.exportFile("sales-report", filters, () => this.salesRows(filters));
  }

  async salesCsv(filters: ReportFilters): Promise<string> {
    return buildCsvWithBom(await this.salesRows(filters));
  }

  async salesRows(filters: ReportFilters): Promise<CsvCell[][]> {
    const orders = await this.prisma.order.findMany({
      where: this.orderWhere(filters),
      include: this.orderInclude(),
      orderBy: { createdAt: "asc" },
    });
    const locale = filters.locale ?? "en";
    const rows: CsvCell[][] = [
      [
        translate(locale, "reports.export.columns.sales.date"),
        translate(locale, "reports.export.columns.sales.order"),
        translate(locale, "reports.export.columns.sales.branch"),
        translate(locale, "reports.export.columns.sales.item"),
        translate(locale, "reports.export.columns.sales.category"),
        translate(locale, "reports.export.columns.sales.quantity"),
        translate(locale, "reports.export.columns.sales.revenue"),
      ],
    ];
    for (const order of orders) {
      for (const item of order.items) {
        if (!this.itemMatchesCategory(item, filters.categoryId)) continue;
        rows.push([
          order.createdAt.toISOString(),
          order.orderNumber,
          order.branch?.name ?? "",
          item.menuItem?.nameTa || item.menuItem?.name || item.menuItemId,
          item.menuItem?.category?.name ?? "",
          item.quantity,
          str(D(item.total)),
        ]);
      }
    }
    return rows;
  }

  private purchaseWhere(filters: ReportFilters): Prisma.PurchaseOrderWhereInput {
    const where: Prisma.PurchaseOrderWhereInput = { status: { not: "CANCELLED" } };
    if (filters.branchId) where.branchId = filters.branchId;
    const date = this.dateWhere(filters);
    if (date) where.createdAt = date;
    if (filters.categoryId) {
      where.items = {
        some: {
          ingredient: {
            recipeItems: { some: { recipe: { menuItem: { categoryId: filters.categoryId } } } },
          },
        },
      };
    }
    return where;
  }

  private summaryOrderInclude() {
    return {
      branch: true,
      items: { include: { menuItem: { include: { category: true } }, addons: true } },
    };
  }

  async summary(query: ReportQuery): Promise<BusinessSummaryReport | ReportFile> {
    const filters = this.filters(query, "last30Days");
    if (isReportExportFormat(filters.format)) {
      return this.exportFile("summary-report", filters, async () => this.summaryRows(await this.businessSummary(filters), filters.locale));
    }
    return this.businessSummary(filters);
  }

  async summaryExportFile(query: ReportQuery): Promise<ReportFile> {
    const filters = this.filters(query, "last30Days", "csv");
    if (!isReportExportFormat(filters.format)) throw new BadRequestException("report.invalidExportFormat");
    return renderReportFile("summary-report", filters.format, this.summaryRows(await this.businessSummary(filters), filters.locale), filters.locale);
  }

  private async businessSummary(filters: ReportFilters): Promise<BusinessSummaryReport> {
    const generatedAt = new Date().toISOString();
    const period = shiftPeriod(filters);
    const current = await this.aggregateSummary(filters, period, generatedAt);

    const previousFrom = period.previousFrom;
    const previousTo = period.previousTo;
    const previous =
      previousFrom && previousTo
        ? await this.aggregateSummary(
            { ...filters, from: previousFrom, to: previousTo },
            {
              ...period,
              from: previousFrom,
              to: previousTo,
              monthDays: daysInMonth(previousFrom),
              previousFrom: null,
              previousTo: null,
            },
            generatedAt
          )
        : null;

    return {
      ...current,
      comparison: {
        sales: metricChange(current.headline.sales, previous?.headline.sales ?? 0),
        orders: metricChange(current.headline.orders, previous?.headline.orders ?? 0),
        buy: metricChange(current.headline.buy, previous?.headline.buy ?? 0),
        payroll: metricChange(current.headline.payroll, previous?.headline.payroll ?? 0),
      },
    };
  }

  private async aggregateSummary(
    filters: ReportFilters,
    period: ShiftedPeriod,
    generatedAt: string
  ): Promise<Omit<BusinessSummaryReport, "comparison">> {
    const date = this.dateWhere(filters);
    const orders = await this.prisma.order.findMany({
      where: this.orderWhere(filters),
      include: this.summaryOrderInclude(),
      orderBy: { createdAt: "asc" },
    });
    const { status: _status, ...orderFiltersWithoutStatus } = this.orderWhere(filters);
    void _status;
    const cancelled = await this.prisma.order.count({
      where: { ...orderFiltersWithoutStatus, status: "CANCELLED" } as Prisma.OrderWhereInput,
    });
    const payments = await this.prisma.payment.findMany({
      where: {
        ...(date ? { createdAt: date } : {}),
        order: this.orderWhere(filters, false),
      },
    });
    // Refunds are attributed to the period in which their source order was
    // created, so a late refund still belongs to the original sales period.
    const refunds = await this.prisma.refund.findMany({
      where: { orderId: { in: orders.map((order) => order.id) } },
    });
    const users = await this.prisma.user.findMany({
      where: {
        active: true,
        deletedAt: null,
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      },
      include: { role: true },
      orderBy: { name: "asc" },
    });
    const attendance = await this.prisma.attendance.findMany({
      where: {
        userId: { in: users.map((user) => user.id) },
        ...(date
          ? { clockIn: { gte: date.gte }, clockOut: { lte: date.lte } }
          : { clockOut: { not: null } }),
      },
    });
    const purchaseOrders = await this.prisma.purchaseOrder.findMany({
      where: this.purchaseWhere(filters),
      include: { supplier: true, items: { include: { ingredient: true } } },
      orderBy: { createdAt: "asc" },
    });

    let salesTotal = D(0);
    let taxTotal = D(0);
    let discountTotal = D(0);
    let serviceChargeTotal = D(0);
    let deliveryChargeTotal = D(0);
    let refundTotal = D(0);
    let buyTotal = D(0);
    let itemsSold = 0;
    let pending = 0;
    let completed = 0;

    const salesByDay: Record<string, Money> = {};
    const buyByDay: Record<string, Money> = {};
    const paymentBreakdown: Record<string, Money> = {};
    const byStatus: Record<string, number> = {};
    const byType: Record<string, number> = {};
    const byHour: Record<string, number> = {};
    const topItems = new Map<string, { name: string; qty: number; revenue: Money }>();
    const topVariants = new Map<string, { name: string; qty: number; revenue: Money }>();
    const topAddons = new Map<string, { name: string; qty: number; revenue: Money }>();
    const orderStatsByUser = new Map<string, { orders: number; sales: Money }>();
    const attendanceByUser = new Map<string, number>();
    const topSuppliers = new Map<string, { name: string; orders: number; amount: Money }>();
    const topIngredients = new Map<string, { name: string; qty: Money; cost: Money }>();

    const addMoney = (target: Record<string, Money>, key: string, value: Numeric): void => {
      target[key] = (target[key] ?? D(0)).plus(value);
    };
    const roundMoneyRecord = (source: Record<string, Money>): Record<string, number> =>
      Object.fromEntries(Object.entries(source).map(([key, value]) => [key, money(value)]));
    const rankedItems = (source: Map<string, { name: string; qty: number; revenue: Money }>) =>
      [...source.values()]
        .map((entry) => ({ name: entry.name, qty: entry.qty, revenue: money(entry.revenue) }))
        .sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name))
        .slice(0, 10);

    for (const order of orders) {
      salesTotal = salesTotal.plus(order.total);
      taxTotal = taxTotal.plus(order.tax);
      discountTotal = discountTotal.plus(order.discount);
      serviceChargeTotal = serviceChargeTotal.plus(order.serviceCharge);
      deliveryChargeTotal = deliveryChargeTotal.plus(order.deliveryCharge);
      const day = utcDateKey(order.createdAt);
      addMoney(salesByDay, day, order.total);
      byStatus[order.status] = (byStatus[order.status] ?? 0) + 1;
      byType[order.type] = (byType[order.type] ?? 0) + 1;
      const hour = String(order.createdAt.getUTCHours()).padStart(2, "0");
      byHour[hour] = (byHour[hour] ?? 0) + 1;
      if (PENDING_STATUSES.has(order.status)) pending += 1;
      if (COMPLETED_STATUSES.has(order.status)) completed += 1;
      if (order.createdById) {
        const stats = orderStatsByUser.get(order.createdById) ?? { orders: 0, sales: D(0) };
        stats.orders += 1;
        stats.sales = stats.sales.plus(order.total);
        orderStatsByUser.set(order.createdById, stats);
      }
      for (const item of order.items) {
        if (!this.itemMatchesCategory(item, filters.categoryId)) continue;
        itemsSold += item.quantity;
        const itemEntry = topItems.get(item.menuItemId) ?? {
          name: item.menuItem?.nameTa || item.menuItem?.name || item.menuItemId,
          qty: 0,
          revenue: D(0),
        };
        itemEntry.qty += item.quantity;
        itemEntry.revenue = itemEntry.revenue.plus(item.total);
        topItems.set(item.menuItemId, itemEntry);

        const variantName = item.variantName?.trim();
        if (variantName) {
          const variant = topVariants.get(variantName) ?? { name: variantName, qty: 0, revenue: D(0) };
          variant.qty += item.quantity;
          variant.revenue = variant.revenue.plus(D(item.unitPrice).times(item.quantity));
          topVariants.set(variantName, variant);
        }
        for (const addon of item.addons) {
          const addonName = addon.addonName.trim();
          if (!addonName) continue;
          const entry = topAddons.get(addonName) ?? { name: addonName, qty: 0, revenue: D(0) };
          entry.qty += addon.quantity;
          entry.revenue = entry.revenue.plus(D(addon.price).times(addon.quantity));
          topAddons.set(addonName, entry);
        }
      }
    }
    if (cancelled > 0) byStatus.CANCELLED = cancelled;

    for (const payment of payments) addMoney(paymentBreakdown, payment.method, payment.amount);
    for (const refund of refunds) refundTotal = refundTotal.plus(refund.amount);
    for (const record of attendance) {
      const hours = attendanceHoursBetween(record.clockIn, record.clockOut);
      if (hours === null) continue;
      attendanceByUser.set(record.userId, (attendanceByUser.get(record.userId) ?? 0) + hours);
    }

    let receivedOrders = 0;
    let pendingOrders = 0;
    for (const purchaseOrder of purchaseOrders) {
      buyTotal = buyTotal.plus(purchaseOrder.total);
      addMoney(buyByDay, utcDateKey(purchaseOrder.createdAt), purchaseOrder.total);
      if (purchaseOrder.status === "RECEIVED") receivedOrders += 1;
      if (purchaseOrder.status === "DRAFT" || purchaseOrder.status === "ORDERED") pendingOrders += 1;
      const supplierName = purchaseOrder.supplier?.name ?? "Unknown supplier";
      const supplier = topSuppliers.get(supplierName) ?? { name: supplierName, orders: 0, amount: D(0) };
      supplier.orders += 1;
      supplier.amount = supplier.amount.plus(purchaseOrder.total);
      topSuppliers.set(supplierName, supplier);
      for (const item of purchaseOrder.items) {
        const ingredientName = item.ingredient.nameTa || item.ingredient.name || item.ingredientId;
        const ingredient = topIngredients.get(ingredientName) ?? { name: ingredientName, qty: D(0), cost: D(0) };
        ingredient.qty = ingredient.qty.plus(item.quantity);
        ingredient.cost = ingredient.cost.plus(D(item.unitCost).times(item.quantity));
        topIngredients.set(ingredientName, ingredient);
      }
    }

    const monthlyPayroll = users.reduce((sum, user) => sum.plus(user.monthlySalary), D(0));
    const periodPayroll = users.reduce(
      (sum, user) => sum.plus(proratedSalary(user.monthlySalary, period.days, period.monthDays)),
      D(0)
    );
    const salesPerStaff = users
      .map((user) => {
        const stats = orderStatsByUser.get(user.id);
        return {
          userId: user.id,
          name: user.name,
          role: user.role?.name ?? "",
          orders: stats?.orders ?? 0,
          sales: money(stats?.sales ?? D(0)),
          monthlySalary: money(user.monthlySalary),
          periodSalary: proratedSalary(user.monthlySalary, period.days, period.monthDays),
          attendanceHours: money(attendanceByUser.get(user.id) ?? 0),
        };
      })
      .sort((a, b) => b.sales - a.sales || a.name.localeCompare(b.name));
    const grossMargin = salesTotal.minus(buyTotal);
    // Order totals already include tax and charges net of discounts; refunds
    // are the only deduction from realized sales for this report.
    const netSales = salesTotal.minus(refundTotal);

    const cart: BusinessSummaryReport["cart"] = {
      itemsSold,
      averageItemsPerOrder: orders.length ? money(D(itemsSold).dividedBy(orders.length)) : 0,
      averageBasketValue: orders.length ? money(salesTotal.dividedBy(orders.length)) : 0,
      topVariants: rankedItems(topVariants),
      topAddons: rankedItems(topAddons),
    };
    const sales: BusinessSummarySales = {
      total: money(salesTotal),
      tax: money(taxTotal),
      discount: money(discountTotal),
      serviceCharge: money(serviceChargeTotal),
      deliveryCharge: money(deliveryChargeTotal),
      refunds: money(refundTotal),
      netSales: money(netSales),
      paymentBreakdown: roundMoneyRecord(paymentBreakdown),
      topItems: rankedItems(topItems),
      byDay: roundMoneyRecord(salesByDay),
    };

    return {
      generatedAt,
      period: {
        from: period.from ? localDateKey(period.from) : null,
        to: period.to ? localDateKey(period.to) : null,
        days: period.days,
      },
      headline: {
        sales: money(salesTotal),
        orders: orders.length,
        buy: money(buyTotal),
        sell: money(salesTotal),
        payroll: money(periodPayroll),
        grossMargin: money(grossMargin),
      },
      cart,
      orders: {
        total: orders.length,
        pending,
        completed,
        cancelled,
        conversionRate: orders.length ? money(D(completed).times(100).dividedBy(orders.length)) : 0,
        byStatus,
        byType,
        byHour,
      },
      sales,
      staff: {
        headcount: users.length,
        monthlyPayroll: money(monthlyPayroll),
        periodPayroll: money(periodPayroll),
        attendanceHours: money(
          [...attendanceByUser.values()].reduce((sum, hours) => sum + hours, 0)
        ),
        salesPerStaff,
      },
      procurement: {
        buyTotal: money(buyTotal),
        sellTotal: money(salesTotal),
        grossMargin: money(grossMargin),
        purchaseOrders: purchaseOrders.length,
        receivedOrders,
        pendingOrders,
        byDay: { buy: roundMoneyRecord(buyByDay), sell: roundMoneyRecord(salesByDay) },
        topSuppliers: [...topSuppliers.values()]
          .map((entry) => ({ name: entry.name, orders: entry.orders, amount: money(entry.amount) }))
          .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name))
          .slice(0, 10),
        topIngredients: [...topIngredients.values()]
          .map((entry) => ({ name: entry.name, qty: money(entry.qty), cost: money(entry.cost) }))
          .sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name))
          .slice(0, 10),
      },
    };
  }

  private summaryRows(report: BusinessSummaryReport, locale: Locale = "en"): CsvCell[][] {
    const rows: CsvCell[][] = [
      [
        translate(locale, "reports.export.columns.summary.section"),
        translate(locale, "reports.export.columns.summary.label"),
        translate(locale, "reports.export.columns.summary.value"),
      ],
    ];
    const section = (name: string): string => translate(locale, `reports.export.sections.${name}`);
    const add = (name: string, label: string, value: CsvCell): void => {
      rows.push([section(name), label, value]);
    };
    const addRecord = (name: string, record: Record<string, number>): void => {
      for (const [key, value] of Object.entries(record)) add(name, key, value);
    };

    add("report", "generatedAt", report.generatedAt);
    add("period", "from", report.period.from ?? "");
    add("period", "to", report.period.to ?? "");
    add("period", "days", report.period.days);

    for (const [key, value] of Object.entries(report.headline)) add("headline", key, value);
    for (const [key, change] of Object.entries(report.comparison)) {
      add("comparison", `${key}.current`, change.current);
      add("comparison", `${key}.previous`, change.previous);
      add("comparison", `${key}.delta`, change.delta ?? "");
    }

    add("cart", "itemsSold", report.cart.itemsSold);
    add("cart", "averageItemsPerOrder", report.cart.averageItemsPerOrder);
    add("cart", "averageBasketValue", report.cart.averageBasketValue);
    report.cart.topVariants.forEach((item, index) =>
      add("cart", `topVariants[${index + 1}].${item.name}`, `qty: ${item.qty}; revenue: ${str(D(item.revenue))}`)
    );
    report.cart.topAddons.forEach((item, index) =>
      add("cart", `topAddons[${index + 1}].${item.name}`, `qty: ${item.qty}; revenue: ${str(D(item.revenue))}`)
    );

    for (const key of ["total", "pending", "completed", "cancelled", "conversionRate"] as const) {
      add("orders", key, report.orders[key]);
    }
    addRecord("orders", report.orders.byStatus);
    addRecord("orders", report.orders.byType);
    addRecord("orders", report.orders.byHour);

    for (const key of ["total", "tax", "discount", "serviceCharge", "deliveryCharge", "refunds", "netSales"] as const) {
      add("sales", key, report.sales[key]);
    }
    addRecord("sales", report.sales.paymentBreakdown);
    report.sales.topItems.forEach((item, index) =>
      add("sales", `topItems[${index + 1}].${item.name}`, `qty: ${item.qty}; revenue: ${str(D(item.revenue))}`)
    );
    addRecord("sales", report.sales.byDay);

    add("staff", "headcount", report.staff.headcount);
    add("staff", "monthlyPayroll", report.staff.monthlyPayroll);
    add("staff", "periodPayroll", report.staff.periodPayroll);
    add("staff", "attendanceHours", report.staff.attendanceHours);
    report.staff.salesPerStaff.forEach((row, index) => {
      add("staff", `[${index + 1}].${row.name}`, `role: ${row.role}; userId: ${row.userId}`);
      add("staff", `[${index + 1}].${row.name}.orders`, row.orders);
      add("staff", `[${index + 1}].${row.name}.sales`, row.sales);
      add("staff", `[${index + 1}].${row.name}.monthlySalary`, row.monthlySalary);
      add("staff", `[${index + 1}].${row.name}.periodSalary`, row.periodSalary);
      add("staff", `[${index + 1}].${row.name}.attendanceHours`, row.attendanceHours);
    });

    for (const key of ["buyTotal", "sellTotal", "grossMargin", "purchaseOrders", "receivedOrders", "pendingOrders"] as const) {
      add("procurement", key, report.procurement[key]);
    }
    addRecord("procurement", report.procurement.byDay.buy);
    addRecord("procurement", report.procurement.byDay.sell);
    report.procurement.topSuppliers.forEach((row, index) =>
      add("procurement", `topSuppliers[${index + 1}].${row.name}`, `orders: ${row.orders}; amount: ${str(D(row.amount))}`)
    );
    report.procurement.topIngredients.forEach((row, index) =>
      add("procurement", `topIngredients[${index + 1}].${row.name}`, `qty: ${row.qty}; cost: ${str(D(row.cost))}`)
    );
    return rows;
  }

  async dashboard(query: ReportQuery): Promise<DashboardReport> {
    const filters = this.filters(query, "today");
    const where = this.orderWhere(filters);

    const orders = await this.prisma.order.findMany({
      where,
      include: { items: { include: { menuItem: true } } },
    });
    const totalSales = orders.reduce((sum, order) => sum.plus(order.total), D(0));

    const inventoryWhere: InventoryWhere = {};
    if (filters.branchId) inventoryWhere.branchId = filters.branchId;
    if (filters.categoryId) {
      inventoryWhere.ingredient = {
        recipeItems: { some: { recipe: { menuItem: { categoryId: filters.categoryId } } } },
      };
    }
    const inventory = await this.prisma.inventory.findMany({
      where: inventoryWhere,
      include: { ingredient: true },
    });

    const bestSellerMap = new Map<string, { name: string; qty: number }>();
    for (const order of orders) {
      for (const item of order.items) {
        if (!this.itemMatchesCategory(item, filters.categoryId)) continue;
        const entry = bestSellerMap.get(item.menuItemId) ?? {
          name: item.menuItem?.nameTa || item.menuItem?.name || item.menuItemId,
          qty: 0,
        };
        entry.qty += item.quantity;
        bestSellerMap.set(item.menuItemId, entry);
      }
    }

    const recentWhere: OrderWhere = { status: { not: "CANCELLED" } };
    if (filters.branchId) recentWhere.branchId = filters.branchId;
    if (filters.categoryId) {
      recentWhere.items = { some: { menuItem: { categoryId: filters.categoryId } } };
    }

    return {
      totalSales: totalSales.toNumber(),
      totalOrders: orders.length,
      avgOrderValue: orders.length ? totalSales.dividedBy(orders.length).toNumber() : 0,
      pending: orders.filter((order) => ["PENDING", "ACCEPTED", "PREPARING"].includes(order.status)).length,
      completed: orders.filter((order) => ["COMPLETED", "READY", "SERVED"].includes(order.status)).length,
      cancelled: await this.prisma.order.count({ where: { ...where, status: "CANCELLED" } }),
      lowStock: inventory.filter((row) => D(row.quantity).lte(row.ingredient.minStock)),
      bestSellers: [...bestSellerMap.values()].sort((a, b) => b.qty - a.qty).slice(0, 5),
      recent: await this.prisma.order.findMany({
        where: recentWhere,
        orderBy: { createdAt: "desc" },
        take: 8,
        include: { items: true, customer: true, table: true },
      }),
    };
  }

  async inventoryPaged(query: ReportQuery): Promise<PagedEnvelope<unknown>> {
    const filters = this.filters(query, "none");
    const where = this.inventoryWhere(filters);
    const skip = (filters.page - 1) * filters.pageSize;
    const [data, total] = await this.prisma.$transaction([
      this.prisma.inventory.findMany({
        where,
        include: { ingredient: true, branch: true },
        orderBy: { updatedAt: "desc" },
        skip,
        take: filters.pageSize,
      }),
      this.prisma.inventory.count({ where }),
    ]);
    return {
      data,
      page: filters.page,
      pageSize: filters.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.pageSize)),
    };
  }

  async inventory(query: ReportQuery): Promise<unknown[] | ReportFile> {
    const filters = this.filters(query, "none");
    if (isReportExportFormat(filters.format)) {
      return this.exportFile("inventory-report", filters, () => this.inventoryRows(filters));
    }
    return this.prisma.inventory.findMany({
      where: this.inventoryWhere(filters),
      include: { ingredient: true, branch: true },
    });
  }

  async inventoryExport(query: ReportQuery): Promise<string> {
    return this.inventoryCsv(this.filters(query, "none"));
  }

  async inventoryExportFile(query: ReportQuery): Promise<ReportFile> {
    const filters = this.filters(query, "none", "csv");
    return this.exportFile("inventory-report", filters, () => this.inventoryRows(filters));
  }

  async inventoryCsv(filters: ReportFilters): Promise<string> {
    return buildCsvWithBom(await this.inventoryRows(filters));
  }

  async inventoryRows(filters: ReportFilters): Promise<CsvCell[][]> {
    const rows = await this.prisma.inventory.findMany({
      where: this.inventoryWhere(filters),
      include: { ingredient: true, branch: true },
      orderBy: [{ branchId: "asc" }, { ingredientId: "asc" }],
    });
    const locale = filters.locale ?? "en";
    const csvRows: CsvCell[][] = [
      [
        translate(locale, "reports.export.columns.inventory.updatedAt"),
        translate(locale, "reports.export.columns.inventory.branch"),
        translate(locale, "reports.export.columns.inventory.ingredient"),
        translate(locale, "reports.export.columns.inventory.ingredientTamil"),
        translate(locale, "reports.export.columns.inventory.quantity"),
        translate(locale, "reports.export.columns.inventory.unit"),
        translate(locale, "reports.export.columns.inventory.minimumStock"),
        translate(locale, "reports.export.columns.inventory.costPerUnit"),
        translate(locale, "reports.export.columns.inventory.stockValue"),
      ],
    ];
    for (const row of rows) {
      csvRows.push([
        row.updatedAt.toISOString(),
        row.branch?.name ?? "",
        row.ingredient.name,
        row.ingredient.nameTa ?? "",
        str(D(row.quantity)),
        row.ingredient.unit,
        str(D(row.ingredient.minStock)),
        str(D(row.ingredient.costPerUnit)),
        str(D(row.quantity).times(row.ingredient.costPerUnit)),
      ]);
    }
    return csvRows;
  }

  private staffWhere(filters: ReportFilters) {
    const date = this.dateWhere(filters);
    return {
      deletedAt: null,
      ...(filters.branchId ? { branchId: filters.branchId } : {}),
      ...(date ? { createdAt: date } : {}),
    };
  }

  async staffPaged(query: ReportQuery): Promise<PagedEnvelope<unknown>> {
    const filters = this.filters(query, "none");
    const where = this.staffWhere(filters);
    const skip = (filters.page - 1) * filters.pageSize;
    const [data, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: STAFF_REPORT_SELECT,
        orderBy: { name: "asc" },
        skip,
        take: filters.pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      data,
      page: filters.page,
      pageSize: filters.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.pageSize)),
    };
  }

  async staff(query: ReportQuery): Promise<unknown[] | ReportFile> {
    const filters = this.filters(query, "none");
    if (isReportExportFormat(filters.format)) return this.exportFile("staff-report", filters, () => this.staffRows(filters));
    return this.prisma.user.findMany({ where: this.staffWhere(filters), select: STAFF_REPORT_SELECT });
  }

  async staffExport(query: ReportQuery): Promise<string> {
    return this.staffCsv(this.filters(query, "none"));
  }

  async staffExportFile(query: ReportQuery): Promise<ReportFile> {
    const filters = this.filters(query, "none", "csv");
    return this.exportFile("staff-report", filters, () => this.staffRows(filters));
  }

  async staffCsv(filters: ReportFilters): Promise<string> {
    return buildCsvWithBom(await this.staffRows(filters));
  }

  async staffRows(filters: ReportFilters): Promise<CsvCell[][]> {
    const users = await this.prisma.user.findMany({
      where: this.staffWhere(filters),
      select: STAFF_REPORT_SELECT,
      orderBy: { name: "asc" },
    });
    const locale = filters.locale ?? "en";
    const rows: CsvCell[][] = [
      [
        translate(locale, "reports.export.columns.staff.name"),
        translate(locale, "reports.export.columns.staff.email"),
        translate(locale, "reports.export.columns.staff.role"),
        translate(locale, "reports.export.columns.staff.branch"),
        translate(locale, "reports.export.columns.staff.status"),
        translate(locale, "reports.export.columns.staff.joined"),
      ],
    ];
    for (const user of users) {
      rows.push([
        user.name,
        user.email,
        user.role?.name ?? "",
        user.branch?.name ?? "",
        user.active
          ? translate(locale, "reports.export.status.active")
          : translate(locale, "reports.export.status.inactive"),
        user.createdAt.toISOString(),
      ]);
    }
    return rows;
  }

  async analytics(query: ReportQuery): Promise<AnalyticsReport> {
    const filters = this.filters(query, "none");
    const orders = await this.prisma.order.findMany({
      where: this.orderWhere(filters),
      include: { customer: true, payments: true },
      orderBy: { createdAt: "asc" },
    });
    const inventory = await this.prisma.inventory.findMany({
      where: filters.branchId ? { branchId: filters.branchId } : {},
      include: { ingredient: true },
    });
    const date = this.dateWhere(filters);
    const wasteRecords = await this.prisma.wasteRecord.findMany({
      where: {
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
        ...(date ? { createdAt: date } : {}),
      },
      include: { ingredient: true },
      orderBy: { createdAt: "desc" },
    });

    return {
      customerLifetimeValue: customerLifetimeValue(orders),
      retention: retentionByMonth(orders),
      reorder: buildReorderAlerts(
        inventory.map((row) => ({
          branchId: row.branchId,
          ingredientId: row.ingredientId,
          name: row.ingredient.name,
          unit: row.ingredient.unit,
          current: row.quantity,
          reorderPoint: row.ingredient.reorderPoint,
          minStock: row.ingredient.minStock,
          leadTimeDays: row.ingredient.leadTimeDays,
        }))
      ),
      wastage: wastageAnalytics(wasteRecords),
    };
  }
}
