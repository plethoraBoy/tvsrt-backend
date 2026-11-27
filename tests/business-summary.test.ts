import "reflect-metadata";
import { BadRequestException, type INestApplication } from "@nestjs/common";
import type { AuditService } from "../src/nest/audit/audit.service.js";
import { PERMISSIONS_KEY } from "../src/nest/common/decorators/permissions.decorator.js";
import { PERMISSIONS } from "../src/nest/common/permissions.js";
import { createNestApp } from "../src/nest/main.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";
import { ReportsController } from "../src/nest/reports/reports.controller.js";
import type { BusinessSummaryReport } from "../src/nest/reports/reports.types.js";
import { UsersService } from "../src/nest/users/users.service.js";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PREFIX = "summary-test-";
const ORDER_ID = `${PREFIX}order`;
const PREVIOUS_ORDER_ID = `${PREFIX}order-previous`;
const PURCHASE_ORDER_ID = `${PREFIX}purchase-order`;
const FROM = "2020-01-01";
const TO = "2020-01-31";

async function clearFixtures(prisma: PrismaService): Promise<void> {
  await prisma.refund.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.payment.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.attendance.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.purchaseOrder.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.supplier.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.order.deleteMany({ where: { id: { startsWith: PREFIX } } });
}

describe("business summary report", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  let branchId: string;
  let cashierId: string;

  beforeAll(async () => {
    app = await createNestApp();
    await app.init();
    prisma = app.get(PrismaService);
    await clearFixtures(prisma);

    const login = await request(app.getHttpServer())
      .post("/api/auth/login")
      .send({ email: "admin@pos.com", password: "password123" });
    expect(login.status).toBe(200);
    token = login.body.accessToken as string;

    const branch = await prisma.branch.findFirstOrThrow();
    const menuItem = await prisma.menuItem.findFirstOrThrow();
    const cashier = await prisma.user.findFirstOrThrow({ where: { email: "cashier@pos.com" } });
    const ingredient = await prisma.ingredient.findFirstOrThrow();
    branchId = branch.id;
    cashierId = cashier.id;

    await prisma.order.create({
      data: {
        id: ORDER_ID,
        orderNumber: "SUMMARY-TEST-001",
        branchId: branch.id,
        type: "DINE_IN",
        status: "COMPLETED",
        subtotal: 95,
        tax: 5,
        total: 100,
        createdById: cashier.id,
        createdAt: new Date("2020-01-15T12:00:00.000Z"),
        items: {
          create: [
            {
              id: `${PREFIX}item`,
              menuItemId: menuItem.id,
              variantName: "Spicy",
              quantity: 2,
              unitPrice: 50,
              total: 100,
              addons: { create: [{ id: `${PREFIX}addon`, addonName: "Extra Spice", price: 10, quantity: 1 }] },
            },
          ],
        },
      },
    });
    await prisma.order.create({
      data: {
        id: PREVIOUS_ORDER_ID,
        orderNumber: "SUMMARY-TEST-000",
        branchId: branch.id,
        type: "TAKEAWAY",
        status: "COMPLETED",
        subtotal: 47.5,
        tax: 2.5,
        total: 50,
        createdById: cashier.id,
        createdAt: new Date("2019-12-15T12:00:00.000Z"),
        items: {
          create: [
            {
              id: `${PREFIX}item-previous`,
              menuItemId: menuItem.id,
              quantity: 1,
              unitPrice: 50,
              total: 50,
            },
          ],
        },
      },
    });
    await prisma.payment.create({
      data: {
        id: `${PREFIX}payment`,
        orderId: ORDER_ID,
        method: "CASH",
        amount: 100,
        createdAt: new Date("2020-01-15T12:05:00.000Z"),
      },
    });
    // Refund created later is attributed to the source order's sales period.
    await prisma.refund.create({
      data: {
        id: `${PREFIX}refund`,
        orderId: ORDER_ID,
        amount: 10,
        createdAt: new Date("2020-02-01T10:00:00.000Z"),
      },
    });
    await prisma.attendance.create({
      data: {
        id: `${PREFIX}attendance`,
        userId: cashier.id,
        clockIn: new Date("2020-01-15T09:00:00.000Z"),
        clockOut: new Date("2020-01-15T17:00:00.000Z"),
        date: new Date("2020-01-15T00:00:00.000Z"),
      },
    });
    await prisma.supplier.create({ data: { id: `${PREFIX}supplier`, name: "Summary Test Supplier" } });
    await prisma.purchaseOrder.create({
      data: {
        id: PURCHASE_ORDER_ID,
        supplierId: `${PREFIX}supplier`,
        branchId: branch.id,
        status: "RECEIVED",
        total: 1000,
        createdAt: new Date("2020-01-15T08:00:00.000Z"),
        items: {
          create: [
            {
              id: `${PREFIX}purchase-item`,
              ingredientId: ingredient.id,
              quantity: 5,
              unitCost: 200,
              receivedQty: 5,
            },
          ],
        },
      },
    });
    await prisma.purchaseOrder.create({
      data: {
        id: `${PREFIX}purchase-order-draft`,
        supplierId: `${PREFIX}supplier`,
        branchId: branch.id,
        status: "DRAFT",
        total: 250,
        createdAt: new Date("2020-01-16T08:00:00.000Z"),
      },
    });
  });

  afterAll(async () => {
    await clearFixtures(prisma);
    await app.close();
  });

  it("returns the shared report shape with period-aligned calculations", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/reports/summary")
      .query({ from: FROM, to: TO, branchId })
      .set("Authorization", `Bearer ${token}`);
    expect(response.status).toBe(200);

    const body = response.body as BusinessSummaryReport;
    expect(Object.keys(body).sort()).toEqual(
      ["cart", "comparison", "generatedAt", "headline", "orders", "period", "procurement", "sales", "staff"].sort()
    );
    expect(body.period).toEqual({ from: FROM, to: TO, days: 31 });
    expect(body.headline).toEqual({ sales: 100, orders: 1, buy: 1250, sell: 100, payroll: 205000, grossMargin: -1150 });
    expect(body.comparison.sales).toEqual({ current: 100, previous: 50, delta: 100 });
    expect(body.comparison.orders).toEqual({ current: 1, previous: 1, delta: 0 });
    expect(body.comparison.buy).toEqual({ current: 1250, previous: 0, delta: null });
    expect(body.comparison.payroll).toEqual({ current: 205000, previous: 205000, delta: 0 });

    expect(body.cart.itemsSold).toBe(2);
    expect(body.cart.averageItemsPerOrder).toBe(2);
    expect(body.cart.averageBasketValue).toBe(100);
    expect(body.cart.topVariants).toEqual([{ name: "Spicy", qty: 2, revenue: 100 }]);
    expect(body.cart.topAddons).toEqual([{ name: "Extra Spice", qty: 1, revenue: 10 }]);

    expect(body.orders.total).toBe(1);
    expect(body.orders.completed).toBe(1);
    expect(body.orders.pending).toBe(0);
    expect(body.orders.cancelled).toBe(0);
    expect(body.orders.conversionRate).toBe(100);
    expect(body.orders.byStatus.COMPLETED).toBe(1);
    expect(body.orders.byType.DINE_IN).toBe(1);
    expect(body.orders.byHour["12"]).toBe(1);

    expect(body.sales.total).toBe(100);
    expect(body.sales.tax).toBe(5);
    expect(body.sales.refunds).toBe(10);
    expect(body.sales.netSales).toBe(90);
    expect(body.sales.paymentBreakdown.CASH).toBe(100);
    expect(body.sales.byDay["2020-01-15"]).toBe(100);

    expect(body.staff.headcount).toBe(5);
    expect(body.staff.monthlyPayroll).toBe(205000);
    expect(body.staff.periodPayroll).toBe(205000);
    expect(body.staff.attendanceHours).toBe(8);
    const cashierRow = body.staff.salesPerStaff.find((row) => row.userId === cashierId);
    expect(cashierRow).toMatchObject({ orders: 1, sales: 100, monthlySalary: 35000, periodSalary: 35000, attendanceHours: 8 });

    expect(body.procurement.buyTotal).toBe(1250);
    expect(body.procurement.sellTotal).toBe(100);
    expect(body.procurement.grossMargin).toBe(-1150);
    expect(body.procurement.purchaseOrders).toBe(2);
    expect(body.procurement.receivedOrders).toBe(1);
    expect(body.procurement.pendingOrders).toBe(1);
    expect(body.procurement.byDay.buy["2020-01-15"]).toBe(1000);
    expect(body.procurement.byDay.buy["2020-01-16"]).toBe(250);
    expect(body.procurement.topSuppliers).toEqual([{ name: "Summary Test Supplier", orders: 2, amount: 1250 }]);
  });

  it("exports flattened summary rows as CSV", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/reports/summary/export")
      .query({ from: FROM, to: TO, format: "csv" })
      .set("Authorization", `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toMatch(/text\/csv/);
    expect(response.headers["content-disposition"]).toContain("summary-report.csv");
    expect(response.text.charCodeAt(0)).toBe(0xfeff);
    expect(response.text).toContain("Section,Label,Value");
    expect(response.text).toContain("Headline");
    expect(response.text).toContain("Procurement");
  });

  it("guards summary endpoints with the report permissions", () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, ReportsController.prototype.summary)).toEqual([
      PERMISSIONS.reports.view,
    ]);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, ReportsController.prototype.summaryExport)).toEqual([
      PERMISSIONS.reports.export,
    ]);
  });

  it("rejects invalid staff monthly salary values", async () => {
    const users = new UsersService(prisma, {} as AuditService);
    for (const salary of [-1, "not-a-number", null, Number.POSITIVE_INFINITY]) {
      await expect(users.update("staff-salary-validation", { monthlySalary: salary })).rejects.toBeInstanceOf(
        BadRequestException
      );
      await expect(users.update("staff-salary-validation", { monthlySalary: salary })).rejects.toThrow(
        "validation.salary.invalid"
      );
    }
  });
});
