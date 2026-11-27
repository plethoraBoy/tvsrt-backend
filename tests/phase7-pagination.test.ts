import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createdAtRange, parseDateFilter, resolvePagination } from "../src/nest/common/dto/pagination.js";
import { OrdersController } from "../src/nest/orders/orders.controller.js";
import { OrdersService } from "../src/nest/orders/orders.service.js";
import { AllExceptionsFilter } from "../src/nest/common/filters/all-exceptions.filter.js";

describe("Phase 7: pagination helpers (no DB)", () => {
  it("keeps legacy behaviour when page/pageSize are absent", () => {
    expect(resolvePagination({})).toBeNull();
    expect(resolvePagination({ page: "", pageSize: undefined })).toBeNull();
  });

  it("computes skip/take when a page is supplied", () => {
    expect(resolvePagination({ page: "3", pageSize: "25" })).toEqual({ page: 3, pageSize: 25, skip: 50, take: 25 });
    expect(resolvePagination({ page: "2" })).toEqual({ page: 2, pageSize: 50, skip: 50, take: 50 });
    expect(resolvePagination({ pageSize: "10" })).toEqual({ page: 1, pageSize: 10, skip: 0, take: 10 });
  });

  it("rejects invalid pagination and date filters with a 400-compatible exception", () => {
    expect(() => resolvePagination({ page: "0" })).toThrow();
    expect(() => resolvePagination({ pageSize: "abc" })).toThrow();
    expect(() => parseDateFilter("not-a-date", "from")).toThrow();
    expect(createdAtRange(parseDateFilter("2026-01-01", "from"), undefined)).toEqual({
      createdAt: { gte: new Date("2026-01-01") },
    });
  });
});

describe("Phase 7: orders list pagination over HTTP (no DB)", () => {
  let app: INestApplication;
  let list: ReturnType<typeof vi.fn>;
  let count: ReturnType<typeof vi.fn>;

  beforeAll(async () => {
    list = vi.fn(async () => [{ id: "order-1" }]);
    count = vi.fn(async () => 42);
    const module = await Test.createTestingModule({
      controllers: [OrdersController],
      providers: [{ provide: OrdersService, useValue: { list, count } }],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("does not send X-Total-Count when pagination is absent", async () => {
    const response = await request(app.getHttpServer()).get("/orders").query({ status: "PENDING" });
    expect(response.status).toBe(200);
    expect(response.headers["x-total-count"]).toBeUndefined();
    expect(list.mock.calls[0][0]).toMatchObject({ status: "PENDING", pagination: undefined });
    expect(count).not.toHaveBeenCalled();
  });

  it("sends X-Total-Count and skip/take when pagination is provided", async () => {
    count.mockClear();
    const response = await request(app.getHttpServer()).get("/orders").query({ page: "2", pageSize: "10", type: "COUNTER" });
    expect(response.status).toBe(200);
    expect(response.headers["x-total-count"]).toBe("42");
    expect(Array.isArray(response.body)).toBe(true);
    expect(list.mock.calls.at(-1)?.[0]).toMatchObject({ type: "COUNTER", pagination: { skip: 10, take: 10 } });
    expect(count).toHaveBeenCalledTimes(1);
  });
});
