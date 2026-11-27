import "reflect-metadata";
import { BadRequestException, ConflictException } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test, type TestingModule } from "@nestjs/testing";
import { randomUUID } from "crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { D } from "../src/nest/common/money";
import { InventoryModule } from "../src/nest/inventory/inventory.module";
import { InventoryStockService } from "../src/nest/inventory/stock.service";
import { PrismaModule } from "../src/nest/prisma/prisma.module";
import { PrismaService } from "../src/nest/prisma/prisma.service";

describe("inventory stock operations", () => {
  let moduleRef: TestingModule;
  let service: InventoryStockService;
  let prisma: PrismaService;
  let branchId: string;
  let otherBranchId: string;
  let restaurantId: string;
  let actorId: string;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, InventoryModule],
    }).compile();
    service = moduleRef.get(InventoryStockService);
    prisma = moduleRef.get(PrismaService);

    const restaurant = await prisma.restaurant.findFirstOrThrow();
    restaurantId = restaurant.id;
    const branch = await prisma.branch.findFirstOrThrow();
    branchId = branch.id;
    actorId = (await prisma.user.findFirstOrThrow()).id;
    const otherBranch = await prisma.branch.create({
      data: {
        restaurantId,
        name: `Stock Other Branch ${randomUUID()}`,
        code: `STK-${randomUUID()}`,
      },
    });
    otherBranchId = otherBranch.id;
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  async function ingredient(name: string, quantity: string, targetBranchId = branchId) {
    const row = await prisma.ingredient.create({
      data: { name: `${name}-${randomUUID()}`, unit: "kg" },
    });
    await prisma.inventory.create({
      data: { branchId: targetBranchId, ingredientId: row.id, quantity },
    });
    return row;
  }

  async function qty(targetBranchId: string, ingredientId: string): Promise<string> {
    const row = await prisma.inventory.findUniqueOrThrow({
      where: { branchId_ingredientId: { branchId: targetBranchId, ingredientId } },
    });
    return row.quantity.toFixed(3);
  }

  async function supplier() {
    return prisma.supplier.create({ data: { name: `Stock Supplier ${randomUUID()}` } });
  }

  async function order(targetBranchId = branchId) {
    return prisma.order.create({
      data: {
        orderNumber: `E3-${randomUUID()}`,
        branchId: targetBranchId,
      },
    });
  }

  it("records opening stock once, rejects negative opening stock and applies absolute set-stock corrections", async () => {
    const item = await prisma.ingredient.create({
      data: { name: `opening-${randomUUID()}`, unit: "kg" },
    });
    const sourceRef = `opening-${randomUUID()}`;

    await expect(
      service.adjustStock({
        branchId,
        ingredientId: item.id,
        quantity: "-1.000",
        type: "OPENING_STOCK",
        reason: "invalid opening count",
        sourceRef: `${sourceRef}-negative`,
        actorId,
      })
    ).rejects.toBeInstanceOf(BadRequestException);

    const opened = await service.adjustStock({
      branchId,
      ingredientId: item.id,
      quantity: "7.500",
      type: "OPENING_STOCK",
      reason: "initial physical count",
      sourceRef,
      actorId,
    });
    expect(opened.replayed).toBe(false);
    expect(opened.movements[0]?.type).toBe("OPENING_STOCK");
    expect(await qty(branchId, item.id)).toBe("7.500");

    await expect(
      service.adjustStock({
        branchId,
        ingredientId: item.id,
        quantity: "1.000",
        type: "OPENING_STOCK",
        reason: "duplicate opening count",
        sourceRef: `${sourceRef}-again`,
        actorId,
      })
    ).rejects.toBeInstanceOf(ConflictException);

    const setReference = `set-${sourceRef}`;
    const corrected = await service.setStock({
      branchId,
      ingredientId: item.id,
      quantity: "9.000",
      reason: "cycle count correction",
      sourceRef: setReference,
      actorId,
    });
    expect(corrected.movements[0]?.type).toBe("RECONCILIATION");
    expect(await qty(branchId, item.id)).toBe("9.000");

    const replay = await service.setStock({
      branchId,
      ingredientId: item.id,
      quantity: "9.000",
      reason: "cycle count correction",
      sourceRef: setReference,
      actorId,
    });
    expect(replay.replayed).toBe(true);
    expect(await qty(branchId, item.id)).toBe("9.000");
  });

  it("receives a purchase order atomically, updates received quantities and replays idempotently", async () => {
    const item = await ingredient("receive");
    const vendor = await supplier();
    const sourceRef = `receive-${randomUUID()}`;
    const created = await service.createPurchaseOrder(
      {
        branchId,
        supplierId: vendor.id,
        status: "ORDERED",
        items: [{ ingredientId: item.id, quantity: "10.000", unitCost: "5.00" }],
        sourceRef,
      },
      actorId
    );
    expect(created.total.toFixed(2)).toBe("50.00");
    const poItem = created.items[0]!;
    const expiryDate = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

    const first = await service.receivePurchaseOrder({
      branchId,
      purchaseOrderId: created.id,
      sourceRef: `${sourceRef}-1`,
      actorId,
      lines: [
        {
          purchaseOrderItemId: poItem.id,
          quantity: "4.000",
          batchCode: `RCV-${randomUUID()}`,
          expiryDate,
        },
      ],
    });
    expect(first.replayed).toBe(false);
    expect(first.movements).toHaveLength(1);
    expect(first.movements[0]?.type).toBe("RECEIPT");
    expect(await qty(branchId, item.id)).toBe("4.000");
    expect((await prisma.purchaseOrderItem.findUniqueOrThrow({ where: { id: poItem.id } })).receivedQty.toFixed(3)).toBe("4.000");
    expect((await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: created.id } })).status).toBe("ORDERED");

    const batches = await prisma.ingredientBatch.findMany({ where: { purchaseOrderItemId: poItem.id } });
    expect(batches).toHaveLength(1);

    const replay = await service.receivePurchaseOrder({
      branchId,
      purchaseOrderId: created.id,
      sourceRef: `${sourceRef}-1`,
      actorId,
      lines: [{ purchaseOrderItemId: poItem.id, quantity: "4.000", batchCode: batches[0]!.batchCode, expiryDate }],
    });
    expect(replay.replayed).toBe(true);
    expect(await qty(branchId, item.id)).toBe("4.000");
    expect(await prisma.ingredientBatch.count({ where: { purchaseOrderItemId: poItem.id } })).toBe(1);
    expect(
      await prisma.stockAdjustment.count({ where: { reason: `PO_RECEIPT:${created.id}:${sourceRef}-1` } })
    ).toBe(1);

    await service.receivePurchaseOrder({
      branchId,
      purchaseOrderId: created.id,
      sourceRef: `${sourceRef}-2`,
      actorId,
      lines: [{ purchaseOrderItemId: poItem.id, quantity: "6.000" }],
    });
    expect(await qty(branchId, item.id)).toBe("10.000");
    expect((await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: created.id } })).status).toBe("RECEIVED");
  });

  it("deducts sale stock atomically, restores customer returns once and blocks insufficient stock", async () => {
    const item = await ingredient("sale", "10.000");
    const saleOrder = await order();

    const first = await service.deductStockForSale({
      branchId,
      orderId: saleOrder.id,
      actorId,
      lines: [{ ingredientId: item.id, quantity: "2.000" }],
    });
    expect(first.deductions[0]?.remaining).toBe("8.000");
    expect(await qty(branchId, item.id)).toBe("8.000");

    const replay = await service.deductStockForSale({
      branchId,
      orderId: saleOrder.id,
      actorId,
      lines: [{ ingredientId: item.id, quantity: "2.000" }],
    });
    expect(replay.replayed).toBe(true);
    expect(await qty(branchId, item.id)).toBe("8.000");
    expect(await prisma.stockAdjustment.count({ where: { reason: `SALE:${saleOrder.id}` } })).toBe(1);

    const returned = await service.returnCustomerStock({
      branchId,
      orderId: saleOrder.id,
      actorId,
      lines: [{ ingredientId: item.id, quantity: "2.000" }],
    });
    expect(returned.movements[0]?.type).toBe("CUSTOMER_RETURN");
    expect(await qty(branchId, item.id)).toBe("10.000");
    await service.returnCustomerStock({
      branchId,
      orderId: saleOrder.id,
      actorId,
      lines: [{ ingredientId: item.id, quantity: "2.000" }],
    });
    expect(await qty(branchId, item.id)).toBe("10.000");
    expect(await prisma.stockAdjustment.count({ where: { reason: `CUSTOMER_RETURN:${saleOrder.id}` } })).toBe(1);

    const insufficientOrder = await order();
    await expect(
      service.deductStockForSale({
        branchId,
        orderId: insufficientOrder.id,
        actorId,
        lines: [{ ingredientId: item.id, quantity: "999.000" }],
      })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await qty(branchId, item.id)).toBe("10.000");
    expect(await prisma.stockAdjustment.count({ where: { reason: `SALE:${insufficientOrder.id}` } })).toBe(0);
  });

  it("allows only one of two concurrent deductions that together exceed stock", async () => {
    const item = await ingredient("concurrent", "10.000");
    const firstOrder = await order();
    const secondOrder = await order();

    const results = await Promise.allSettled([
      service.deductStockForSale({
        branchId,
        orderId: firstOrder.id,
        actorId,
        lines: [{ ingredientId: item.id, quantity: "6.000" }],
      }),
      service.deductStockForSale({
        branchId,
        orderId: secondOrder.id,
        actorId,
        lines: [{ ingredientId: item.id, quantity: "6.000" }],
      }),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect(await qty(branchId, item.id)).toBe("4.000");
  });

  it("requires adjustment reasons, enforces non-negative stock unless configured and blocks duplicates", async () => {
    const item = await ingredient("adjust", "5.000");
    const sourceRef = `adjust-${randomUUID()}`;
    await expect(
      service.adjustStock({
        branchId,
        ingredientId: item.id,
        quantity: "-1.000",
        type: "ADJUSTMENT",
        sourceRef,
        actorId,
      })
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.adjustStock({
        branchId,
        ingredientId: item.id,
        quantity: "-1.000",
        type: "SPOILAGE",
        sourceRef: `${sourceRef}-spoilage`,
        actorId,
      })
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.adjustStock({
        branchId,
        ingredientId: item.id,
        quantity: "-1.000",
        type: "WASTAGE",
        sourceRef: `${sourceRef}-wastage`,
        actorId,
      })
    ).rejects.toBeInstanceOf(BadRequestException);

    const adjusted = await service.adjustStock({
      branchId,
      ingredientId: item.id,
      quantity: "-2.000",
      type: "ADJUSTMENT",
      reason: "cycle count",
      sourceRef,
      actorId,
    });
    expect(adjusted.movements[0]?.reason).toContain("cycle count");
    expect(await qty(branchId, item.id)).toBe("3.000");
    const movements = await prisma.stockAdjustment.findMany({
      where: { branchId, ingredientId: item.id, reason: "cycle count" },
    });
    expect(movements).toHaveLength(1);
    expect(movements[0]?.userId).toBe(actorId);

    await service.adjustStock({
      branchId,
      ingredientId: item.id,
      quantity: "-2.000",
      type: "ADJUSTMENT",
      reason: "cycle count",
      sourceRef,
      actorId,
    });
    expect(await qty(branchId, item.id)).toBe("3.000");

    await expect(
      service.adjustStock({
        branchId,
        ingredientId: item.id,
        quantity: "-99.000",
        type: "ADJUSTMENT",
        reason: "overdraw",
        sourceRef: `${sourceRef}-overdraw`,
        actorId,
      })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await qty(branchId, item.id)).toBe("3.000");

    await service.setConfig({ allowNegative: true, reason: "inventory stock test" }, actorId);
    try {
      await service.adjustStock({
        branchId,
        ingredientId: item.id,
        quantity: "-5.000",
        type: "ADJUSTMENT",
        reason: "configured negative",
        sourceRef: `${sourceRef}-negative`,
        actorId,
      });
      expect(await qty(branchId, item.id)).toBe("-2.000");
    } finally {
      await service.setConfig({ allowNegative: false, reason: "restore inventory stock test" }, actorId);
    }
  });

  it("transfers stock between valid branches with paired movements and branch isolation", async () => {
    const item = await ingredient("transfer", "10.000");
    const sourceRef = `transfer-${randomUUID()}`;

    const transferred = await service.transferStock({
      branchId,
      destinationBranchId: otherBranchId,
      ingredientId: item.id,
      quantity: "4.000",
      reason: "rebalance",
      sourceRef,
      actorId,
    });
    expect(transferred.movements.map((movement) => movement.type)).toEqual(["TRANSFER_OUT", "TRANSFER_IN"]);
    expect(await qty(branchId, item.id)).toBe("6.000");
    expect(await qty(otherBranchId, item.id)).toBe("4.000");

    await service.transferStock({
      branchId,
      destinationBranchId: otherBranchId,
      ingredientId: item.id,
      quantity: "4.000",
      reason: "rebalance",
      sourceRef,
      actorId,
    });
    expect(await qty(branchId, item.id)).toBe("6.000");
    expect(await qty(otherBranchId, item.id)).toBe("4.000");

    await expect(
      service.transferStock({
        branchId,
        destinationBranchId: "missing-branch",
        ingredientId: item.id,
        quantity: "1.000",
        reason: "invalid",
        sourceRef: `${sourceRef}-invalid`,
        actorId,
      })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("reserves, releases and rejects committing a released reservation", async () => {
    const item = await ingredient("reserve", "6.000");
    const sourceRef = `reserve-${randomUUID()}`;
    await service.reserveStock({
      branchId,
      lines: [{ ingredientId: item.id, quantity: "3.000" }],
      reason: "assembly hold",
      sourceRef,
      actorId,
    });
    expect(await qty(branchId, item.id)).toBe("3.000");

    await service.releaseReservation({
      branchId,
      lines: [{ ingredientId: item.id, quantity: "3.000" }],
      reason: "order cancelled",
      sourceRef,
      actorId,
    });
    expect(await qty(branchId, item.id)).toBe("6.000");

    await expect(
      service.commitReservation({
        branchId,
        lines: [{ ingredientId: item.id, quantity: "3.000" }],
        reason: "late commit",
        sourceRef,
        actorId,
      })
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("returns supplier stock against received PO quantities", async () => {
    const item = await ingredient("supplier-return", "0.000");
    const vendor = await supplier();
    const sourceRef = `supplier-return-${randomUUID()}`;
    const created = await service.createPurchaseOrder(
      {
        branchId,
        supplierId: vendor.id,
        status: "ORDERED",
        items: [{ ingredientId: item.id, quantity: "5.000", unitCost: "2.00" }],
        sourceRef,
      },
      actorId
    );
    const poItem = created.items[0]!;
    await service.receivePurchaseOrder({
      branchId,
      purchaseOrderId: created.id,
      sourceRef: `${sourceRef}-receive`,
      actorId,
      lines: [{ purchaseOrderItemId: poItem.id, quantity: "5.000" }],
    });
    expect(await qty(branchId, item.id)).toBe("5.000");

    await service.returnSupplierStock({
      branchId,
      ingredientId: item.id,
      quantity: "2.000",
      reason: "damaged on arrival",
      sourceRef: `${sourceRef}-return`,
      purchaseOrderItemId: poItem.id,
      actorId,
    });
    expect(await qty(branchId, item.id)).toBe("3.000");
    expect((await prisma.purchaseOrderItem.findUniqueOrThrow({ where: { id: poItem.id } })).receivedQty.toFixed(3)).toBe("3.000");

    await expect(
      service.returnSupplierStock({
        branchId,
        ingredientId: item.id,
        quantity: "9.000",
        reason: "too much",
        sourceRef: `${sourceRef}-too-much`,
        purchaseOrderItemId: poItem.id,
        actorId,
      })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("approves, receives, invoices and pays a purchase order with a stable supplier balance", async () => {
    const item = await ingredient("po-lifecycle", "0.000");
    const vendor = await supplier();
    const sourceRef = `po-lifecycle-${randomUUID()}`;
    const created = await service.createPurchaseOrder(
      {
        branchId,
        supplierId: vendor.id,
        status: "DRAFT",
        items: [{ ingredientId: item.id, quantity: "5.000", unitCost: "4.00" }],
        sourceRef,
      },
      actorId
    );
    expect(created.status).toBe("DRAFT");
    expect(created.total.toFixed(2)).toBe("20.00");

    const approved = await service.approvePurchaseOrder(
      created.id,
      { branchId, sourceRef: `${sourceRef}-approve`, reason: "approved for purchase" },
      actorId
    );
    expect(approved.status).toBe("ORDERED");
    const approveReplay = await service.approvePurchaseOrder(
      created.id,
      { branchId, sourceRef: `${sourceRef}-approve`, reason: "approved for purchase" },
      actorId
    );
    expect(approveReplay.replayed).toBe(true);

    const poItem = created.items[0]!;
    await service.receivePurchaseOrder({
      branchId,
      purchaseOrderId: created.id,
      sourceRef: `${sourceRef}-receive`,
      lines: [{ purchaseOrderItemId: poItem.id, quantity: "5.000" }],
      actorId,
    });
    expect(await qty(branchId, item.id)).toBe("5.000");
    expect((await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: created.id } })).status).toBe("RECEIVED");

    const invoiceRef = `INV-${randomUUID()}`;
    const invoice = await service.recordSupplierDocument(
      {
        supplierId: vendor.id,
        reference: invoiceRef,
        amount: "20.00",
        purchaseOrderId: created.id,
        taxRate: "0",
        reason: "purchase invoice",
      },
      "INVOICE",
      actorId
    );
    expect(invoice.kind).toBe("INVOICE");
    expect(invoice.amount).toBe("20.00");
    const invoiceReplay = (await service.recordSupplierDocument(
      {
        supplierId: vendor.id,
        reference: invoiceRef,
        amount: "20.00",
        purchaseOrderId: created.id,
        taxRate: "0",
        reason: "purchase invoice",
      },
      "INVOICE",
      actorId
    )) as typeof invoice & { replayed?: boolean };
    expect(invoiceReplay.replayed).toBe(true);
    await expect(
      service.recordSupplierDocument(
        {
          supplierId: vendor.id,
          reference: invoiceRef,
          amount: "21.00",
          purchaseOrderId: created.id,
          taxRate: "0",
          reason: "different invoice",
        },
        "INVOICE",
        actorId
      )
    ).rejects.toBeInstanceOf(ConflictException);

    await service.recordSupplierDocument(
      {
        supplierId: vendor.id,
        reference: `PAY-${randomUUID()}`,
        amount: "8.00",
        purchaseOrderId: created.id,
        reason: "part payment",
      },
      "PAYMENT",
      actorId
    );

    const balance = await service.supplierBalance(vendor.id);
    expect(balance.invoiced).toBe("20.00");
    expect(balance.paid).toBe("8.00");
    expect(balance.outstanding).toBe("12.00");
    expect(balance.openPurchaseOrderValue).toBe("0.00");
  });

  it("writes off damaged batches and reconciles aggregate stock against active batches", async () => {
    const item = await ingredient("batch-writeoff", "5.000");
    const sourceRef = `writeoff-${randomUUID()}`;
    const batch = await prisma.ingredientBatch.create({
      data: {
        batchCode: `WO-${randomUUID()}`,
        branchId,
        ingredientId: item.id,
        quantity: "5.000",
        expiryDate: new Date(Date.now() + 30 * 86_400_000),
      },
    });

    const writtenOff = await service.writeOffBatch({
      branchId,
      ingredientId: item.id,
      batchId: batch.id,
      quantity: "1.000",
      type: "SPOILAGE",
      reason: "expired stock",
      sourceRef,
      actorId,
    });
    expect(writtenOff.movements[0]?.type).toBe("SPOILAGE");
    expect((await prisma.ingredientBatch.findUniqueOrThrow({ where: { id: batch.id } })).quantity.toFixed(3)).toBe("4.000");
    expect(await qty(branchId, item.id)).toBe("4.000");
    expect(await prisma.batchUsage.count({ where: { batchId: batch.id } })).toBe(1);

    const reconciliation = await service.getReconciliation(branchId, item.id);
    expect(reconciliation.current).toBe("4.000");
    expect(reconciliation.batchTotal).toBe("4.000");
    expect(reconciliation.variance).toBe("0.000");

    await prisma.inventory.update({
      where: { branchId_ingredientId: { branchId, ingredientId: item.id } },
      data: { quantity: "3.000" },
    });
    const fixed = await service.reconcileStock({
      branchId,
      ingredientId: item.id,
      reason: "batch count",
      sourceRef: `reconcile-${randomUUID()}`,
      actorId,
    });
    expect(fixed.movements[0]?.quantity).toBe("1.000");
    expect(await qty(branchId, item.id)).toBe("4.000");
  });
});
