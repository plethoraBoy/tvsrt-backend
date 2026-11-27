import "reflect-metadata";
import { BadRequestException, ConflictException } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import { Test, type TestingModule } from "@nestjs/testing";
import { randomUUID } from "crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { D } from "../src/nest/common/money";
import { PERMISSIONS_KEY } from "../src/nest/common/decorators/permissions.decorator";
import { PERMISSIONS } from "../src/nest/common/permissions";
import { IngredientBatchesService } from "../src/nest/inventory/batches.service";
import { InventoryController } from "../src/nest/inventory/inventory.controller";
import { InventoryModule } from "../src/nest/inventory/inventory.module";
import { PrismaModule } from "../src/nest/prisma/prisma.module";
import { PrismaService } from "../src/nest/prisma/prisma.service";

const NOW = new Date("2026-11-21T12:00:00.000Z");

function dateInDays(days: number): string {
  return new Date(NOW.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

describe("ingredient batch tracking", () => {
  let moduleRef: TestingModule;
  let service: IngredientBatchesService;
  let controller: InventoryController;
  let prisma: PrismaService;
  let branchId: string;
  let otherBranchId: string;
  let ingredientId: string;
  let supplierId: string;
  let purchaseOrderId: string;
  let otherPurchaseOrderId: string;
  let purchaseOrderItemId: string;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, InventoryModule],
    }).compile();
    service = moduleRef.get(IngredientBatchesService);
    controller = moduleRef.get(InventoryController);
    prisma = moduleRef.get(PrismaService);

    const branch = await prisma.branch.findFirstOrThrow();
    const ingredient = await prisma.ingredient.findFirstOrThrow();
    branchId = branch.id;
    ingredientId = ingredient.id;

    const otherBranch = await prisma.branch.create({
      data: { restaurantId: branch.restaurantId, name: "Batch Other Branch", code: `BATCH-${randomUUID()}` },
    });
    otherBranchId = otherBranch.id;

    const supplier = await prisma.supplier.create({ data: { name: `Batch Supplier ${randomUUID()}` } });
    supplierId = supplier.id;

    const order = await prisma.purchaseOrder.create({
      data: {
        supplierId,
        branchId,
        status: "RECEIVED",
        total: "1250.00",
        items: {
          create: { ingredientId, quantity: "10.000", unitCost: "125.00", receivedQty: "10.000" },
        },
      },
      include: { items: true },
    });
    purchaseOrderId = order.id;
    purchaseOrderItemId = order.items[0]?.id ?? "";

    const otherOrder = await prisma.purchaseOrder.create({
      data: { supplierId, branchId: otherBranchId, status: "DRAFT", total: "0" },
    });
    otherPurchaseOrderId = otherOrder.id;
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  it("creates branch-scoped batches with decimal-safe quantities and PO linkage", async () => {
    const batch = await service.create({
      branchId,
      ingredientId,
      batchCode: `BATCH-A-${randomUUID()}`,
      expiryDate: dateInDays(2),
      quantity: "1.250",
      unitCost: "120.50",
      supplierId,
      purchaseOrderId,
      purchaseOrderItemId,
      notes: "cold storage",
    });

    expect(batch.quantity).toBe("1.250");
    expect(batch.unitCost).toBe("120.50");
    expect(batch.branchId).toBe(branchId);
    expect(batch.supplierId).toBe(supplierId);
    expect(batch.purchaseOrderId).toBe(purchaseOrderId);
    expect(batch.purchaseOrderItemId).toBe(purchaseOrderItemId);
    expect(batch.ingredient.unit).toBe("kg");

    const expiring = await service.expiring({ branchId, days: 3 }, NOW);
    const match = expiring.find((row) => row.id === batch.id);
    expect(match?.daysUntilExpiry).toBe(2);
    expect(match?.expiryStatus).toBe("soon");
    expect(expiring.some((row) => row.id === batch.id)).toBe(true);
  });

  it("records usage atomically without touching aggregate inventory", async () => {
    const batch = await service.create({
      branchId,
      ingredientId,
      batchCode: `BATCH-B-${randomUUID()}`,
      expiryDate: dateInDays(5),
      quantity: "0.750",
    });
    const location = { branchId_ingredientId: { branchId, ingredientId } };
    const before = await prisma.inventory.findUniqueOrThrow({ where: location });

    const result = await service.recordUsage(
      batch.id,
      { quantity: "0.125", usageType: "WASTAGE", reason: "spoilage" },
      "user-1"
    );

    expect(result.batch.quantity).toBe("0.625");
    expect(result.usage.quantity).toBe("0.125");
    expect(result.usage.usageType).toBe("WASTAGE");
    expect(result.usage.userId).toBe("user-1");
    expect(D(before.quantity).eq(D((await prisma.inventory.findUniqueOrThrow({ where: location })).quantity))).toBe(true);
    expect(await service.usageHistory(batch.id)).toHaveLength(1);

    await expect(service.recordUsage(batch.id, { quantity: "1" })).rejects.toBeInstanceOf(
      BadRequestException
    );
    const afterFailed = await prisma.ingredientBatch.findUniqueOrThrow({ where: { id: batch.id } });
    expect(afterFailed.quantity.toFixed(3)).toBe("0.625");
  });

  it("excludes consumed batches and includes expired batches only when asked", async () => {
    const consumed = await service.create({
      branchId,
      ingredientId,
      batchCode: `BATCH-C-${randomUUID()}`,
      expiryDate: dateInDays(1),
      quantity: "0.100",
    });
    await service.recordUsage(consumed.id, { quantity: "0.100" });

    const active = await service.list({ branchId, includeConsumed: false });
    expect(active.some((row) => row.id === consumed.id)).toBe(false);

    const expired = await service.create({
      branchId,
      ingredientId,
      batchCode: `BATCH-D-${randomUUID()}`,
      expiryDate: dateInDays(-1),
      quantity: "1.000",
    });

    expect((await service.expiring({ branchId }, NOW)).some((row) => row.id === expired.id)).toBe(false);
    const withExpired = await service.expiring({ branchId, includeExpired: true }, NOW);
    const expiredRow = withExpired.find((row) => row.id === expired.id);
    expect(expiredRow?.expiryStatus).toBe("expired");
    expect(expiredRow?.daysUntilExpiry).toBe(-1);
  });

  it("rejects invalid quantities, cross-branch POs and duplicate codes", async () => {
    await expect(
      service.create({
        branchId,
        ingredientId,
        batchCode: `BATCH-E-${randomUUID()}`,
        expiryDate: dateInDays(1),
        quantity: "1.2345",
      })
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.create({
        branchId,
        ingredientId,
        batchCode: `BATCH-F-${randomUUID()}`,
        expiryDate: dateInDays(1),
        quantity: "1",
        supplierId,
        purchaseOrderId: otherPurchaseOrderId,
      })
    ).rejects.toBeInstanceOf(BadRequestException);

    const duplicateCode = `BATCH-G-${randomUUID()}`;
    await service.create({
      branchId,
      ingredientId,
      batchCode: duplicateCode,
      expiryDate: dateInDays(1),
      quantity: "1",
    });
    await expect(
      service.create({
        branchId,
        ingredientId,
        batchCode: duplicateCode,
        expiryDate: dateInDays(1),
        quantity: "1",
      })
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("requires inventory permissions on batch routes", () => {
    const reflector = new Reflector();
    expect(reflector.getAllAndOverride(PERMISSIONS_KEY, [controller.createBatch])).toEqual([
      PERMISSIONS.inventory.manage,
    ]);
    expect(reflector.getAllAndOverride(PERMISSIONS_KEY, [controller.expiringBatches])).toEqual([
      PERMISSIONS.inventory.view,
    ]);
    expect(reflector.getAllAndOverride(PERMISSIONS_KEY, [controller.recordBatchUsage])).toEqual([
      PERMISSIONS.inventory.manage,
    ]);
  });
});
