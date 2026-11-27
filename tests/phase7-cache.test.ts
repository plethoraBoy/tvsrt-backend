import "reflect-metadata";
import type { CallHandler, ExecutionContext } from "@nestjs/common";
import { lastValueFrom, of } from "rxjs";
import { describe, expect, it, vi } from "vitest";
import { ReadCacheService, READ_CACHE_TTL_SECONDS, stableCacheKey } from "../src/nest/common/cache.service.js";
import { MenuCacheInvalidationInterceptor } from "../src/nest/menu/cache-invalidation.interceptor.js";
import type { RedisService } from "../src/nest/common/redis.service.js";

function fakeRedis() {
  const store = new Map<string, { value: string; ttl?: number }>();
  return {
    get: vi.fn(async (key: string) => store.get(key)?.value ?? null),
    set: vi.fn(async (key: string, value: string, ttl?: number) => {
      store.set(key, { value, ttl });
    }),
    del: vi.fn(async (key: string) => {
      store.delete(key);
    }),
    pruneExpired: vi.fn(),
  };
}

describe("Phase 7: read cache (no DB)", () => {
  it("caches list results under a short TTL and reuses them across reads", async () => {
    const redis = fakeRedis();
    const cache = new ReadCacheService(redis as unknown as RedisService);
    const loader = vi.fn(async () => [{ id: "item-1", name: "Dosa" }]);

    const first = await cache.getOrSet("menu-items", "category=c1", loader);
    const second = await cache.getOrSet("menu-items", "category=c1", loader);

    expect(first).toEqual(second);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(redis.set).toHaveBeenCalledWith(expect.stringContaining("readcache:menu-items"), expect.any(String), READ_CACHE_TTL_SECONDS);
    expect(READ_CACHE_TTL_SECONDS).toBeGreaterThanOrEqual(30);
    expect(READ_CACHE_TTL_SECONDS).toBeLessThanOrEqual(60);
  });

  it("isolates filter variants and invalidates a whole namespace on a write", async () => {
    const redis = fakeRedis();
    const cache = new ReadCacheService(redis as unknown as RedisService);
    const loader = vi.fn(async (name: string) => [{ name }]);

    await cache.getOrSet("categories", "search=a", () => loader("a"));
    await cache.getOrSet("categories", "search=b", () => loader("b"));
    await cache.getOrSet("categories", "search=a", () => loader("a"));
    expect(loader).toHaveBeenCalledTimes(2);

    await cache.invalidate("categories");
    await cache.getOrSet("categories", "search=a", () => loader("a"));
    expect(loader).toHaveBeenCalledTimes(3);
    expect(redis.pruneExpired).toHaveBeenCalled();
  });

  it("serializes cached Decimals exactly like the HTTP JSON replacer", async () => {
    const redis = fakeRedis();
    const cache = new ReadCacheService(redis as unknown as RedisService);
    const decimalLike = { toFixed: () => "10.00", toString: () => "10" };

    await cache.getOrSet("menu-items", "prices", async () => [{ price: decimalLike }]);
    const cached = await cache.getOrSet("menu-items", "prices", async () => [{ price: "stale" }]);
    expect(cached).toEqual([{ price: 10 }]);
  });

  it("produces stable keys independent of parameter order", () => {
    expect(stableCacheKey({ page: "2", search: "dosa" })).toBe(stableCacheKey({ search: "dosa", page: "2" }));
  });
});

describe("Phase 7: menu write invalidation (no DB)", () => {
  it("invalidates both list namespaces after writes but not after reads", async () => {
    const cache = { invalidate: vi.fn(async () => undefined) };
    const interceptor = new MenuCacheInvalidationInterceptor(cache as never);
    const context = (method: string) =>
      ({ getType: () => "http", switchToHttp: () => ({ getRequest: () => ({ method, path: "/api/menu-items" }) }) }) as unknown as ExecutionContext;
    const next = { handle: () => of("ok") } as CallHandler;

    await lastValueFrom(interceptor.intercept(context("GET"), next));
    expect(cache.invalidate).not.toHaveBeenCalled();

    await lastValueFrom(interceptor.intercept(context("POST"), next));
    expect(cache.invalidate.mock.calls.map((call) => call[0]).sort()).toEqual(["categories", "menu-items"]);
  });
});
