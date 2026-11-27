import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { OrdersService } from "../src/nest/orders/orders.service.js";
import { IdempotencyService } from "../src/nest/common/idempotency.service.js";
import type { PrismaService } from "../src/nest/prisma/prisma.service.js";
import type { RedisService } from "../src/nest/common/redis.service.js";
import type { AuditService } from "../src/nest/audit/audit.service.js";

/**
 * Pure unit test: no database is touched. The real IdempotencyService is used
 * with in-memory fakes so the replay path (not a stubbed replay) is exercised.
 */
function makeHarness() {
  const cache = new Map<string, string>();
  const redis = {
    get: vi.fn(async (key: string) => cache.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      cache.set(key, value);
    }),
    del: vi.fn(async (key: string) => {
      cache.delete(key);
    }),
    pruneExpired: vi.fn(),
  };

  const idempotencyRows = new Map<string, { scope: string; key: string; requestHash: string; status: string; response?: string }>();
  const calls = { orderCreate: 0, stockDeduct: 0, kitchenTicket: 0, taxRead: 0 };

  const order = {
    id: "order-1",
    orderNumber: "ORD-0001",
    branchId: "branch-1",
    items: [],
    table: null,
    customer: null,
    payments: [],
    kitchenTickets: [],
    invoice: null,
  };

  const prisma: Record<string, any> = {
    idempotencyKey: {
      findMany: vi.fn(async () => []),
      findUnique: vi.fn(async ({ where }: any) => idempotencyRows.get(`${where.scope_key.scope}:${where.scope_key.key}`) ?? null),
      create: vi.fn(async ({ data }: any) => {
        idempotencyRows.set(`${data.scope}:${data.key}`, { ...data });
        return data;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = idempotencyRows.get(`${where.scope_key.scope}:${where.scope_key.key}`);
        Object.assign(row ?? {}, data);
        return row;
      }),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    taxConfig: {
      findFirst: vi.fn(async () => {
        calls.taxRead += 1;
        return null;
      }),
    },
    menuItem: {
      findMany: vi.fn(async () => [
        {
          id: "item-1",
          name: "Dosa",
          price: "100.00",
          taxRate: "0",
          available: true,
          station: "MAIN",
          hasVariants: false,
          variants: [],
          recipes: [{ items: [{ ingredientId: "ing-1", quantity: "1" }] }],
          addonGroups: [],
        },
      ]),
    },
    order: {
      create: vi.fn(async () => {
        calls.orderCreate += 1;
        return order;
      }),
    },
    kitchenTicket: {
      createMany: vi.fn(async () => {
        calls.kitchenTicket += 1;
        return { count: 1 };
      }),
    },
    inventory: {
      findUnique: vi.fn(async () => ({ quantity: "10.000" })),
      updateMany: vi.fn(async () => {
        calls.stockDeduct += 1;
        return { count: 1 };
      }),
    },
    $transaction: vi.fn(async (handler: (tx: unknown) => Promise<unknown>) => handler(prisma)),
  };

  const audit = { record: vi.fn(async () => undefined) };
  const idempotency = new IdempotencyService(prisma as unknown as PrismaService, redis as unknown as RedisService);
  const orders = new OrdersService(prisma as unknown as PrismaService, idempotency, audit as unknown as AuditService);
  return { orders, prisma, redis, audit, calls };
}

const input = {
  branchId: "branch-1",
  items: [{ menuItemId: "item-1", quantity: 2 }],
};

describe("Phase 7: order creation idempotency (no DB)", () => {
  it("replays one order for a repeated Idempotency-Key without a second stock movement", async () => {
    const { orders, calls, audit } = makeHarness();

    const first = await orders.create(input, undefined, "same-key");
    const second = await orders.create(input, undefined, "same-key");

    expect(second.id).toBe(first.id);
    expect(calls.orderCreate).toBe(1);
    expect(calls.stockDeduct).toBe(1);
    expect(calls.kitchenTicket).toBe(1);
    // The whole handler (not just the writes) ran once.
    expect(calls.taxRead).toBe(1);
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it("a different key still creates a distinct order", async () => {
    const { orders, calls } = makeHarness();
    await orders.create(input, undefined, "key-a");
    await orders.create(input, undefined, "key-b");
    expect(calls.orderCreate).toBe(2);
    expect(calls.stockDeduct).toBe(2);
  });
});
