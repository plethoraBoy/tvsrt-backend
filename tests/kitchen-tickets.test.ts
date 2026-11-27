import "reflect-metadata";
import { ConfigModule } from "@nestjs/config";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AuditModule } from "../src/nest/audit/audit.module.js";
import { CommonModule } from "../src/nest/common/common.module.js";
import { KitchenController } from "../src/nest/kitchen/kitchen.controller.js";
import { OrdersModule } from "../src/nest/orders/orders.module.js";
import { OrdersService } from "../src/nest/orders/orders.service.js";
import { PrismaModule } from "../src/nest/prisma/prisma.module.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";
import { socket } from "../src/lib/socket.js";

interface Emission {
  room: string;
  event: string;
  payload: any;
}

describe("Kitchen tickets", () => {
  let moduleRef: TestingModule;
  let orders: OrdersService;
  let kitchen: KitchenController;
  let prisma: PrismaService;
  let emissions: Emission[];
  const previousIo = socket.io;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, CommonModule, AuditModule, OrdersModule],
      providers: [KitchenController],
    }).compile();
    orders = moduleRef.get(OrdersService);
    kitchen = moduleRef.get(KitchenController);
    prisma = moduleRef.get(PrismaService);
  });

  beforeEach(() => {
    emissions = [];
    (socket as { io: any }).io = {
      to: (room: string) => ({
        emit: (event: string, payload: any) => {
          emissions.push({ room, event, payload });
        },
      }),
    };
  });

  afterAll(async () => {
    (socket as { io: any }).io = previousIo;
    await moduleRef.close();
  });

  it("creates tickets for every prepared item station in all service order types", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    for (const [index, type] of ["DINE_IN", "TAKEAWAY", "DELIVERY", "COUNTER", "ONLINE"].entries()) {
      const order = await orders.create(
        {
          branchId: branch.id,
          type,
          items: [
            { menuItemId: "item-0", quantity: 1 }, // MAIN
            { menuItemId: "item-6", quantity: 1 }, // BEVERAGES
          ],
        },
        undefined,
        `kitchen-ticket-creation-${index}`
      );
      const stations = await prisma.kitchenTicket.findMany({ where: { orderId: order.id }, select: { station: true } });
      expect(stations.map((ticket) => ticket.station).sort()).toEqual(["BEVERAGES", "MAIN"]);
      expect(order.items.every((item) => item.status === "PENDING")).toBe(true);
    }
  });

  it("propagates ticket status to order items and emits to the kitchen room", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const order = await orders.create(
      {
        branchId: branch.id,
        type: "DINE_IN",
        items: [
          { menuItemId: "item-0", quantity: 1 }, // MAIN
          { menuItemId: "item-6", quantity: 1 }, // BEVERAGES
        ],
      },
      undefined,
      "kitchen-ticket-status-order"
    );
    const tickets = await prisma.kitchenTicket.findMany({ where: { orderId: order.id } });
    const main = tickets.find((ticket) => ticket.station === "MAIN")!;
    const beverages = tickets.find((ticket) => ticket.station === "BEVERAGES")!;
    const user = {
      id: (await prisma.user.findFirstOrThrow()).id,
      branchId: branch.id,
      role: { name: "STAFF" },
    } as any;
    const request = { ip: "127.0.0.1", headers: { "user-agent": "test" } } as any;

    await expect(kitchen.update(main.id, { status: "SURPRISE" }, user, request)).rejects.toThrow(
      /Invalid kitchen ticket status/
    );

    await kitchen.update(main.id, { status: "PREPARING" }, user, request);
    let items = await prisma.orderItem.findMany({ where: { orderId: order.id }, include: { menuItem: true } });
    expect(items.find((item) => item.menuItem.station === "MAIN")?.status).toBe("PREPARING");
    expect(items.find((item) => item.menuItem.station === "BEVERAGES")?.status).toBe("PENDING");
    expect(emissions.some((entry) => entry.room === `kitchen:${branch.id}` && entry.event === "ticket:updated")).toBe(true);

    await kitchen.update(beverages.id, { status: "READY" }, user, request);
    await kitchen.update(main.id, { status: "READY" }, user, request);
    items = await prisma.orderItem.findMany({ where: { orderId: order.id } });
    expect(items.every((item) => item.status === "READY")).toBe(true);

    const settled = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(settled.status).toBe("READY");
    expect(
      await prisma.auditLog.count({ where: { entity: "KitchenTicket", entityId: main.id, action: "STATUS" } })
    ).toBeGreaterThan(0);
    expect(emissions.some((entry) => entry.room === `kitchen:${branch.id}` && entry.event === "order:updated")).toBe(true);
  });
});
