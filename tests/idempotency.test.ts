import "reflect-metadata";
import { BadRequestException } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CommonModule } from "../src/nest/common/common.module.js";
import { IdempotencyService } from "../src/nest/common/idempotency.service.js";
import { RedisService } from "../src/nest/common/redis.service.js";
import { PrismaModule } from "../src/nest/prisma/prisma.module.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";

describe("IdempotencyService", () => {
  let moduleRef: TestingModule;
  let idempotency: IdempotencyService;
  let prisma: PrismaService;
  let redis: RedisService;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, CommonModule],
    }).compile();
    idempotency = moduleRef.get(IdempotencyService);
    prisma = moduleRef.get(PrismaService);
    redis = moduleRef.get(RedisService);
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  it("replays the original response without re-running the handler", async () => {
    let calls = 0;
    const payload = { amount: 100, orderId: "order-1" };
    const first = await idempotency.run("tests.replay", "key-1", payload, async () => {
      calls += 1;
      return { id: "payment-1", amount: 100 };
    });
    const second = await idempotency.run("tests.replay", "key-1", payload, async () => {
      calls += 1;
      return { id: "payment-1", amount: 100 };
    });

    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(second.value).toEqual(first.value);
    expect(calls).toBe(1);
  });

  it("rejects reuse of a key with a different payload", async () => {
    await idempotency.run("tests.conflict", "key-2", { amount: 100 }, async () => ({ id: "payment-2" }));
    await expect(
      idempotency.run("tests.conflict", "key-2", { amount: 200 }, async () => ({ id: "payment-3" }))
    ).rejects.toThrow(BadRequestException);
  });

  it("treats an expired durable key as unused and cleans it up", async () => {
    const key = `key-expired-${Date.now()}`;
    await prisma.idempotencyKey.create({
      data: {
        scope: "tests.expiry",
        key,
        requestHash: "stale-hash",
        status: "COMPLETED",
        response: "{}",
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    await redis.set(
      `idem:tests.expiry:${key}`,
      JSON.stringify({ requestHash: "stale-hash", response: JSON.stringify({ id: "stale" }) }),
      3600
    );

    let calls = 0;
    const result = await idempotency.run("tests.expiry", key, { amount: 1 }, async () => {
      calls += 1;
      return { id: "fresh" };
    });

    expect(result).toEqual({ value: { id: "fresh" }, replayed: false });
    expect(calls).toBe(1);
    const stored = await prisma.idempotencyKey.findUnique({ where: { scope_key: { scope: "tests.expiry", key } } });
    expect(stored?.status).toBe("COMPLETED");
    expect(stored?.requestHash).not.toBe("stale-hash");
    const cached = await redis.get(`idem:tests.expiry:${key}`);
    expect(JSON.parse(cached ?? "{}")).toMatchObject({ response: JSON.stringify({ id: "fresh" }) });
  });

  it("expires in-memory cache entries using the supplied TTL", async () => {
    const redis = new RedisService({ get: () => undefined } as any);
    await redis.set("tests.ttl", "value", 1);
    expect(await redis.get("tests.ttl")).toBe("value");

    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.now() + 2_000);
      expect(await redis.get("tests.ttl")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
