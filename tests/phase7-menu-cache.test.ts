import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CategoriesController } from "../src/nest/menu/menu.controller.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";
import { RedisService } from "../src/nest/common/redis.service.js";
import { ReadCacheService } from "../src/nest/common/cache.service.js";
import { MenuCacheInvalidationInterceptor } from "../src/nest/menu/cache-invalidation.interceptor.js";

/** Pure HTTP test: caching + invalidation wiring with a fake Prisma/Redis. */
describe("Phase 7: menu list cache over HTTP (no DB)", () => {
  let app: INestApplication;
  let findMany: ReturnType<typeof vi.fn>;
  let create: ReturnType<typeof vi.fn>;

  beforeAll(async () => {
    findMany = vi.fn(async () => [{ id: "cat-1", name: "Snacks" }]);
    create = vi.fn(async ({ data }: { data: unknown }) => ({ id: "cat-2", ...(data as object) }));
    const store = new Map<string, string>();
    const redis = {
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      set: vi.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
      del: vi.fn(async (key: string) => {
        store.delete(key);
      }),
      pruneExpired: vi.fn(),
    };
    const module = await Test.createTestingModule({
      controllers: [CategoriesController],
      providers: [
        { provide: PrismaService, useValue: { menuCategory: { findMany, count: vi.fn(async () => 1), create } } },
        { provide: RedisService, useValue: redis },
        ReadCacheService,
        { provide: APP_INTERCEPTOR, useClass: MenuCacheInvalidationInterceptor },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("returns an array with X-Total-Count and serves the second read from cache", async () => {
    const first = await request(app.getHttpServer()).get("/categories").query({ page: "1", pageSize: "5" });
    const second = await request(app.getHttpServer()).get("/categories").query({ page: "1", pageSize: "5" });

    expect(first.status).toBe(200);
    expect(Array.isArray(first.body)).toBe(true);
    expect(first.headers["x-total-count"]).toBe("1");
    expect(second.body).toEqual(first.body);
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it("invalidates the cached list after a write in the same module", async () => {
    const write = await request(app.getHttpServer()).post("/categories").send({ name: "Drinks" });
    expect(write.status).toBe(201);
    expect(create).toHaveBeenCalledTimes(1);

    const after = await request(app.getHttpServer()).get("/categories").query({ page: "1", pageSize: "5" });
    expect(after.status).toBe(200);
    expect(findMany).toHaveBeenCalledTimes(2);
  });
});
