import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { OrdersController } from "../src/nest/orders/orders.controller.js";
import { OrdersService } from "../src/nest/orders/orders.service.js";
import { AllExceptionsFilter } from "../src/nest/common/filters/all-exceptions.filter.js";

/** Pure HTTP test: the service is a spy, so no Prisma call can reach a database. */
describe("Phase 7: order DTO validation (no DB)", () => {
  let app: INestApplication;
  let create: ReturnType<typeof vi.fn>;
  let updateStatus: ReturnType<typeof vi.fn>;
  let assertOrderAccess: ReturnType<typeof vi.fn>;

  beforeAll(async () => {
    create = vi.fn(async () => ({ id: "order-1" }));
    updateStatus = vi.fn(async () => ({ id: "order-1", status: "ACCEPTED" }));
    assertOrderAccess = vi.fn(async () => ({ id: "order-1", branchId: "branch-1" }));
    const module = await Test.createTestingModule({
      controllers: [OrdersController],
      providers: [
        {
          provide: OrdersService,
          useValue: { create, updateStatus, assertOrderAccess, list: vi.fn(), count: vi.fn() },
        },
      ],
    }).compile();

    app = module.createNestApplication();
    // Same global pipe/filter configuration as createNestApp in main.ts.
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("returns the standard 400 envelope for a malformed DTO without calling the service", async () => {
    create.mockClear();
    const response = await request(app.getHttpServer())
      .post("/orders")
      .set("Idempotency-Key", "bad-payload")
      .send({ branchId: "branch-1", items: [{ menuItemId: 42, quantity: "not-a-number" }] });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ statusCode: 400, code: "validationFailed", error: "BAD_REQUEST" });
    expect(create).not.toHaveBeenCalled();
  });

  it("keeps every legitimate field of a valid create payload", async () => {
    create.mockClear();
    const payload = {
      branchId: "branch-1",
      tableId: "table-1",
      customerId: "customer-1",
      type: "COUNTER",
      notes: "no onion",
      discount: "10.00",
      serviceCharge: "5",
      deliveryCharge: 2,
      interState: false,
      items: [
        {
          menuItemId: "item-1",
          quantity: 2,
          variantName: "Large",
          notes: "extra spicy",
          discount: "1.00",
          addons: [{ addonId: "addon-1", quantity: 2, price: "10.00" }],
        },
      ],
    };
    const response = await request(app.getHttpServer()).post("/orders").send(payload);

    expect(response.status).toBe(201);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toEqual(payload);
  });

  it("rejects an unknown order status before the service is reached", async () => {
    updateStatus.mockClear();
    const response = await request(app.getHttpServer()).patch("/orders/order-1/status").send({ status: "BOGUS" });
    expect(response.status).toBe(400);
    expect(updateStatus).not.toHaveBeenCalled();
  });

  it("accepts a valid status update and passes the reason through", async () => {
    updateStatus.mockClear();
    const response = await request(app.getHttpServer())
      .patch("/orders/order-1/status")
      .send({ status: "ACCEPTED", reason: "kitchen confirmed" });
    expect(response.status).toBe(200);
    expect(updateStatus.mock.calls[0]).toEqual(["order-1", "ACCEPTED", "kitchen confirmed", expect.anything()]);
  });
});
