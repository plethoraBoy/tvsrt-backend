import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { OrdersController } from "../src/nest/orders/orders.controller.js";
import { OrdersService } from "../src/nest/orders/orders.service.js";
import { AllExceptionsFilter } from "../src/nest/common/filters/all-exceptions.filter.js";
import { createOrderSchema } from "../../restaurant-pos/packages/validation/src/index.js";

const CLIENT_ID = "9f8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const IDEMPOTENCY_KEY = "2b1a0c9d-8e7f-4a6b-9c5d-3e2f1a0b9c8d";

describe("mobile POS clientId mapping (pure, no DB)", () => {
  it("the shared create schema accepts a uuid clientId", () => {
    const parsed = createOrderSchema.parse({
      branchId: "branch-1",
      type: "COUNTER",
      clientId: CLIENT_ID,
      items: [{ menuItemId: "item-1", quantity: 1, unitPriceMinor: 100, addonTotalMinor: 0, taxRule: { cgstRate: 0, sgstRate: 0, igstRate: 0, mode: "EXCLUSIVE", interState: false } }],
      idempotencyKey: IDEMPOTENCY_KEY,
    });
    expect(parsed.clientId).toBe(CLIENT_ID);
  });

  it("the shared create schema rejects a non-uuid clientId", () => {
    const result = createOrderSchema.safeParse({
      branchId: "branch-1",
      type: "COUNTER",
      clientId: "not-a-uuid",
      items: [{ menuItemId: "item-1", quantity: 1, unitPriceMinor: 100, addonTotalMinor: 0, taxRule: { cgstRate: 0, sgstRate: 0, igstRate: 0, mode: "EXCLUSIVE", interState: false } }],
      idempotencyKey: IDEMPOTENCY_KEY,
    });
    expect(result.success).toBe(false);
  });
});

describe("POST /orders with a clientId (mocked service, no DB)", () => {
  let app: INestApplication;
  let create: ReturnType<typeof vi.fn>;

  beforeAll(async () => {
    create = vi.fn(async () => ({ id: "order-1", clientId: CLIENT_ID }));
    const module = await Test.createTestingModule({
      controllers: [OrdersController],
      providers: [{ provide: OrdersService, useValue: { create } }],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const payload = {
    branchId: "branch-1",
    type: "COUNTER",
    clientId: CLIENT_ID,
    idempotencyKey: IDEMPOTENCY_KEY,
    items: [{ menuItemId: "item-1", quantity: 1 }],
  };

  it("persists clientId and uses the body idempotency key when no header is sent", async () => {
    create.mockClear();
    const response = await request(app.getHttpServer()).post("/orders").send(payload);
    expect(response.status).toBe(201);
    expect(create).toHaveBeenCalledTimes(1);
    const [input, , key] = create.mock.calls[0];
    expect(input).toMatchObject({ branchId: "branch-1", clientId: CLIENT_ID });
    expect(key).toBe(IDEMPOTENCY_KEY);
  });

  it("prefers the Idempotency-Key header over the body key", async () => {
    create.mockClear();
    const response = await request(app.getHttpServer())
      .post("/orders")
      .set("Idempotency-Key", "header-key")
      .send(payload);
    expect(response.status).toBe(201);
    expect(create.mock.calls[0][2]).toBe("header-key");
  });

  it("rejects a malformed clientId before reaching the service", async () => {
    create.mockClear();
    const response = await request(app.getHttpServer())
      .post("/orders")
      .send({ ...payload, clientId: "bad-id" });
    expect(response.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });
});
