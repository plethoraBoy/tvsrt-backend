import "reflect-metadata";
import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test, type TestingModule } from "@nestjs/testing";
import { readFileSync } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AuditModule } from "../src/nest/audit/audit.module.js";
import type { AuthenticatedUser } from "../src/nest/common/decorators/current-user.decorator.js";
import { parseBody } from "../src/nest/common/input-validation.js";
import { userCreateSchema } from "../src/nest/common/write-schemas.js";
import { CustomersController } from "../src/nest/customers/customers.controller.js";
import { CustomersModule } from "../src/nest/customers/customers.module.js";
import { IngredientBatchesService } from "../src/nest/inventory/batches.service.js";
import { InventoryController } from "../src/nest/inventory/inventory.controller.js";
import { InventoryModule } from "../src/nest/inventory/inventory.module.js";
import { InvoicesController } from "../src/nest/payments/payments.controller.js";
import { PaymentsModule } from "../src/nest/payments/payments.module.js";
import { PrismaModule } from "../src/nest/prisma/prisma.module.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";
import { ReportsController } from "../src/nest/reports/reports.controller.js";
import { CommonModule } from "../src/nest/common/common.module.js";
import { UsersController } from "../src/nest/users/users.controller.js";
import { UsersService as UsersServiceForTest } from "../src/nest/users/users.service.js";
import { UsersModule } from "../src/nest/users/users.module.js";

describe("fork backend hardening", () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let usersController: UsersController;
  let customersController: CustomersController;
  let inventoryController: InventoryController;
  let invoicesController: InvoicesController;
  let batches: IngredientBatchesService;

  let mainBranchId: string;
  let otherBranchId: string;
  let admin: AuthenticatedUser;
  let cashier: AuthenticatedUser;
  const suffix = randomUUID().slice(0, 8);
  const createdUserIds: string[] = [];
  const createdShiftIds: string[] = [];
  const createdCustomerIds: string[] = [];
  const createdBatchIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdInvoiceIds: string[] = [];

  function auth(user: {
    id: string;
    email: string;
    username?: string | null;
    name: string;
    roleId: string;
    branchId: string | null;
    role: { id: string; name: string } | null;
  }): AuthenticatedUser {
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      name: user.name,
      roleId: user.roleId,
      branchId: user.branchId,
      role: user.role ? { id: user.role.id, name: user.role.name } : null,
    };
  }

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        PrismaModule,
        CommonModule,
        AuditModule,
        UsersModule,
        CustomersModule,
        InventoryModule,
        PaymentsModule,
      ],
    }).compile();

    prisma = moduleRef.get(PrismaService);
    usersController = moduleRef.get(UsersController);
    customersController = moduleRef.get(CustomersController);
    inventoryController = moduleRef.get(InventoryController);
    invoicesController = moduleRef.get(InvoicesController);
    batches = moduleRef.get(IngredientBatchesService);

    mainBranchId = (await prisma.branch.findFirstOrThrow()).id;
    const restaurant = await prisma.restaurant.findFirstOrThrow();
    const otherBranch = await prisma.branch.create({
      data: { restaurantId: restaurant.id, name: `Hardening Branch ${suffix}`, code: `HARDEN-${suffix}` },
    });
    otherBranchId = otherBranch.id;

    const adminUser = await prisma.user.findUniqueOrThrow({
      where: { email: "admin@pos.com" },
      include: { role: true },
    });
    const cashierUser = await prisma.user.findUniqueOrThrow({
      where: { email: "cashier@pos.com" },
      include: { role: true },
    });
    admin = auth(adminUser);
    cashier = auth(cashierUser);
  });

  afterAll(async () => {
    await prisma.batchUsage.deleteMany({ where: { batchId: { in: createdBatchIds } } });
    if (createdBatchIds.length) await prisma.ingredientBatch.deleteMany({ where: { id: { in: createdBatchIds } } });
    if (createdInvoiceIds.length) await prisma.invoice.deleteMany({ where: { id: { in: createdInvoiceIds } } });
    if (createdOrderIds.length) await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    if (createdShiftIds.length) await prisma.shift.deleteMany({ where: { id: { in: createdShiftIds } } });
    if (createdCustomerIds.length) {
      await prisma.loyaltyTransaction.deleteMany({ where: { customerId: { in: createdCustomerIds } } });
      await prisma.customer.deleteMany({ where: { id: { in: createdCustomerIds } } });
    }
    if (createdUserIds.length) await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    await prisma.branch.deleteMany({ where: { id: otherBranchId } });
    await moduleRef.close();
  });

  it("rejects password-less staff creation in both the service and controller", async () => {
    const payload = { name: "No Password", email: `no-password-${suffix}@pos.com`, roleId: admin.roleId };
    await expect(usersController.create(payload, admin)).rejects.toBeInstanceOf(BadRequestException);

    const usersService = moduleRef.get(UsersServiceForTest);
    await expect(usersService.create(payload, admin.id)).rejects.toBeInstanceOf(BadRequestException);
  });

  it("strips mass-assignment fields from staff payloads and pins branch scope", async () => {
    const email = `scoped-staff-${suffix}@pos.com`;
    const parsed = parseBody(userCreateSchema, {
      id: "attacker-id",
      createdAt: "2000-01-01T00:00:00.000Z",
      deletedAt: "2000-01-01T00:00:00.000Z",
      name: "Scoped Staff",
      email,
      password: "password123",
      roleId: cashier.roleId,
      branchId: otherBranchId,
    });
    expect(parsed).not.toHaveProperty("id");
    expect(parsed).not.toHaveProperty("deletedAt");

    const created = await usersController.create(
      {
        id: "attacker-id",
        deletedAt: "2000-01-01T00:00:00.000Z",
        name: "Scoped Staff",
        email,
        password: "password123",
        roleId: cashier.roleId,
        branchId: otherBranchId,
      },
      cashier
    );
    createdUserIds.push(created.id);
    expect(created.id).not.toBe("attacker-id");
    expect(created.branchId).toBe(mainBranchId);
  });

  it("always derives a non-admin branch and blocks cross-branch staff management", async () => {
    const created = await usersController.create(
      {
        name: "Branch Pinned Staff",
        email: `branch-pin-${suffix}@pos.com`,
        password: "password123",
        roleId: cashier.roleId,
      },
      cashier
    );
    createdUserIds.push(created.id);
    expect(created.branchId).toBe(mainBranchId);

    const moved = await usersController.update(
      created.id,
      { name: "Still In Branch", branchId: otherBranchId },
      cashier
    );
    expect(moved.branchId).toBe(mainBranchId);

    const foreign = await usersController.create(
      {
        name: "Foreign Staff",
        email: `foreign-staff-${suffix}@pos.com`,
        password: "password123",
        roleId: cashier.roleId,
        branchId: otherBranchId,
      },
      admin
    );
    createdUserIds.push(foreign.id);

    await expect(usersController.update(foreign.id, { name: "Hacked" }, cashier)).rejects.toBeInstanceOf(
      ForbiddenException
    );
    await expect(usersController.remove(foreign.id, cashier)).rejects.toBeInstanceOf(ForbiddenException);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: foreign.id } })).toMatchObject({
      name: "Foreign Staff",
      branchId: otherBranchId,
    });
  });

  it("does not let a non-superadmin assign the superadmin role", async () => {
    await expect(
      usersController.create(
        {
          name: "Unauthorized Admin",
          email: `role-escalation-${suffix}@pos.com`,
          password: "password123",
          roleId: admin.roleId,
        },
        cashier
      )
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("forces report and export branch filters to the caller's branch", async () => {
    const queries: Array<Record<string, unknown>> = [];
    const fakeReports = {
      dashboard: async (query: Record<string, unknown>) => {
        queries.push(query);
        return {};
      },
      salesExportFile: async (query: Record<string, unknown>) => {
        queries.push(query);
        return { filename: "sales.csv", contentType: "text/csv", body: Buffer.from("csv") };
      },
    };
    const reports = new ReportsController(fakeReports as any);
    const res = { setHeader: () => res } as any;

    await reports.dashboard({ branchId: otherBranchId }, undefined, cashier);
    await reports.salesExport({ branchId: otherBranchId }, res, undefined, cashier);

    expect(queries).toHaveLength(2);
    for (const query of queries) expect(query.branchId).toBe(mainBranchId);
  });

  it("hides cross-branch invoices and receipts behind a 404", async () => {
    const order = await prisma.order.create({
      data: {
        orderNumber: `harden-invoice-${suffix}`,
        branchId: otherBranchId,
        status: "COMPLETED",
        total: 100,
      },
    });
    createdOrderIds.push(order.id);
    const invoice = await prisma.invoice.create({
      data: {
        orderId: order.id,
        invoiceNumber: `HARDEN-INV-${suffix}`,
        subtotal: 100,
        total: 100,
      },
    });
    createdInvoiceIds.push(invoice.id);

    await expect(invoicesController.get(invoice.id, cashier)).rejects.toBeInstanceOf(NotFoundException);
    await expect(invoicesController.byOrder(order.id, cashier)).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      invoicesController.pdf(invoice.id, undefined, undefined, undefined, undefined, undefined, undefined, undefined, cashier)
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      invoicesController.receipt(invoice.id, undefined, undefined, undefined, undefined, undefined, undefined, undefined, cashier)
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      invoicesController.shareWhatsapp(invoice.id, undefined, undefined, undefined, undefined, undefined, undefined, undefined, cashier)
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(invoicesController.get(invoice.id, admin)).resolves.toMatchObject({ id: invoice.id });
  });

  it("scopes inventory writes to the caller's branch and actor", async () => {
    const reason = `hardening-adjust-${suffix}`;
    await inventoryController.adjust(
      {
        branchId: otherBranchId,
        ingredientId: "ing-0",
        quantity: 2,
        type: "ADJUSTMENT",
        reason,
        userId: admin.id,
      },
      cashier
    );

    const adjustment = await prisma.stockAdjustment.findFirstOrThrow({ where: { reason } });
    expect(adjustment.branchId).toBe(mainBranchId);
    expect(adjustment.userId).toBe(cashier.id);

    await inventoryController.setStock(
      { branchId: otherBranchId, ingredientId: "ing-1", quantity: 7 },
      cashier
    );
    expect(
      await prisma.inventory.findUnique({
        where: { branchId_ingredientId: { branchId: otherBranchId, ingredientId: "ing-1" } },
      })
    ).toBeNull();
    expect(
      await prisma.inventory.findUniqueOrThrow({
        where: { branchId_ingredientId: { branchId: mainBranchId, ingredientId: "ing-1" } },
      })
    ).toBeTruthy();
  });

  it("scopes ingredient batches and never trusts a body userId", async () => {
    const batch = await batches.create({
      branchId: mainBranchId,
      ingredientId: "ing-2",
      batchCode: `BATCH-${suffix}`,
      expiryDate: "2030-01-01",
      quantity: 10,
    });
    createdBatchIds.push(batch.id);

    const usage = await inventoryController.recordBatchUsage(
      batch.id,
      { quantity: 1, userId: admin.id, reason: `hardening-usage-${suffix}` },
      cashier
    );
    expect(usage.usage.userId).toBe(cashier.id);

    const foreignBatch = await batches.create({
      branchId: otherBranchId,
      ingredientId: "ing-2",
      batchCode: `BATCH-FOREIGN-${suffix}`,
      expiryDate: "2030-01-01",
      quantity: 10,
    });
    createdBatchIds.push(foreignBatch.id);
    await expect(
      inventoryController.recordBatchUsage(foreignBatch.id, { quantity: 1 }, cashier)
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("scopes staff listings, attendance and shift writes to branch and actor", async () => {
    const listed = await usersController.list(otherBranchId, undefined, cashier);
    expect(listed.length).toBeGreaterThan(0);
    for (const row of listed) expect(row.branchId).toBe(mainBranchId);

    const attendance = await usersController.attendance(admin.id, cashier);
    for (const row of attendance) expect(row.userId).toBe(cashier.id);

    const shift = await usersController.createShift(
      { userId: admin.id, branchId: otherBranchId },
      cashier
    );
    createdShiftIds.push(shift.id);
    expect(shift.userId).toBe(cashier.id);
    expect(shift.branchId).toBe(mainBranchId);

    const foreignShift = await prisma.shift.create({
      data: { userId: cashier.id, branchId: otherBranchId },
    });
    createdShiftIds.push(foreignShift.id);
    await expect(usersController.updateShift(foreignShift.id, {}, cashier)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("makes loyalty redemption race-safe with a conditional balance update", async () => {
    const customer = await prisma.customer.create({
      data: { name: `Loyalty Race ${suffix}`, loyaltyPoints: 10 },
    });
    createdCustomerIds.push(customer.id);

    const results = await Promise.allSettled([
      customersController.loyalty(customer.id, { points: 10, type: "REDEEM" }),
      customersController.loyalty(customer.id, { points: 10, type: "REDEEM" }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect(await prisma.loyaltyTransaction.count({ where: { customerId: customer.id } })).toBe(1);
    const after = await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } });
    expect(Number(after.loyaltyPoints)).toBe(0);
  });

  it("installs a global whitelist ValidationPipe in the Nest gateway", () => {
    const main = readFileSync(path.resolve(__dirname, "../src/nest/main.ts"), "utf8");
    expect(main).toMatch(/useGlobalPipes\(new ValidationPipe\(\{\s*whitelist:\s*true/);
  });
});
