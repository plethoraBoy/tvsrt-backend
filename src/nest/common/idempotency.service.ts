import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "./redis.service";
import { isRetryableRequestError } from "./retryable-request.exception";

export interface IdempotentResult<T> {
  value: T;
  replayed: boolean;
}

/** Matches the one-day Redis cache TTL so DB and cache expiry stay aligned. */
const IDEMPOTENCY_TTL_SECONDS = 86_400;

@Injectable()
export class IdempotencyService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisService) private readonly redis: RedisService
  ) {}

  static hash(payload: unknown): string {
    const { createHash } = require("crypto") as typeof import("crypto");
    return createHash("sha256").update(IdempotencyService.stringify(payload)).digest("hex");
  }

  private static stringify(value: unknown): string {
    if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
    if (Array.isArray(value)) return `[${value.map((entry) => IdempotencyService.stringify(entry)).join(",")}]`;
    return `{${Object.keys(value as object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${IdempotencyService.stringify((value as Record<string, unknown>)[key])}`)
      .join(",")}}`;
  }

  async run<T>(scope: string, key: string | undefined, payload: unknown, handler: () => Promise<T>): Promise<IdempotentResult<T>> {
    if (!key) return { value: await handler(), replayed: false };
    await this.cleanupExpired();
    const requestHash = IdempotencyService.hash(payload);
    const cacheKey = `idem:${scope}:${key}`;
    const where = { scope_key: { scope, key } };

    const cached = await this.redis.get(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as { requestHash: string; response: string };
      if (parsed.requestHash !== requestHash) throw new BadRequestException("Idempotency-Key was reused with a different payload");
      return { value: JSON.parse(parsed.response) as T, replayed: true };
    }

    const existing = await this.prisma.idempotencyKey.findUnique({ where });
    if (existing) {
      if (existing.expiresAt && existing.expiresAt.getTime() <= Date.now()) {
        // The cache may outlive a DB row created by an older deployment. Drop
        // both copies so an expired key can be used again.
        await this.prisma.idempotencyKey.deleteMany({ where: { scope, key } });
        await this.redis.del(cacheKey);
      } else {
        if (existing.requestHash !== requestHash) throw new BadRequestException("Idempotency-Key was reused with a different payload");
        if (existing.status === "COMPLETED" && existing.response) {
          return { value: JSON.parse(existing.response) as T, replayed: true };
        }
        if (existing.status === "FAILED") {
          throw new ConflictException("Idempotency-Key request previously failed; retry with a new key");
        }
        throw new ConflictException("Idempotency-Key request is still in progress");
      }
    }

    try {
      await this.prisma.idempotencyKey.create({
        data: {
          scope,
          key,
          requestHash,
          status: "PENDING",
          expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_SECONDS * 1000),
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Idempotency-Key request is still in progress");
      }
      throw error;
    }

    try {
      const value = await handler();
      const response = JSON.stringify(value, decimalSafeReplacer);
      // Start the durable TTL when the result becomes replayable, matching the
      // cache TTL and avoiding a stale cache entry after the DB row expires.
      await this.prisma.idempotencyKey.update({
        where,
        data: {
          status: "COMPLETED",
          response,
          resourceId: extractId(value),
          expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_SECONDS * 1000),
        },
      });
      await this.redis.set(cacheKey, JSON.stringify({ requestHash, response }), IDEMPOTENCY_TTL_SECONDS);
      return { value, replayed: false };
    } catch (error) {
      // Retryable conflicts are raised inside a transaction before any write
      // commits, so the key can be released for a same-key retry.
      if (isRetryableRequestError(error)) {
        try {
          await this.prisma.idempotencyKey.deleteMany({ where: { scope, key } });
          await this.redis.del(cacheKey);
        } catch (cleanupError) {
          throw combinedFailure("Retryable handler failed and its idempotency key could not be released", error, cleanupError);
        }
        throw error;
      }

      // Never delete the key after an ordinary failed handler: writes the
      // handler committed before throwing would otherwise be replayed.
      // Persist the terminal state so retries fail deterministically.
      try {
        await this.prisma.idempotencyKey.update({
          where,
          data: { status: "FAILED", response: JSON.stringify({ error: "HANDLER_FAILED" }) },
        });
      } catch (markError) {
        throw combinedFailure("Handler failed and its idempotency key could not be marked FAILED", error, markError);
      }

      try {
        await this.redis.del(`idem:${scope}:${key}`);
      } catch (cacheError) {
        throw combinedFailure("Handler failed and its idempotency cache entry could not be cleared", error, cacheError);
      }
      throw error;
    }
  }

  /** Best-effort cleanup of expired durable keys and their cache entries. */
  private async cleanupExpired(): Promise<void> {
    const expired = await this.prisma.idempotencyKey.findMany({
      where: { expiresAt: { lte: new Date() } },
      select: { id: true, scope: true, key: true },
    });
    if (expired.length) {
      await this.prisma.idempotencyKey.deleteMany({ where: { id: { in: expired.map((row) => row.id) } } });
      // Redis entries can outlive the DB row because their TTL starts after
      // the handler completes; clear both stores before the key is reusable.
      await Promise.allSettled(expired.map((row) => this.redis.del(`idem:${row.scope}:${row.key}`)));
    }
    this.redis.pruneExpired();
  }
}

function extractId(value: unknown): string | null {
  if (value && typeof value === "object" && "id" in value) return String((value as { id: unknown }).id);
  return null;
}

function combinedFailure(message: string, handlerError: unknown, secondaryError: unknown): Error {
  const describe = (error: unknown) =>
    error instanceof Error ? error.message : typeof error === "string" ? error : JSON.stringify(error);
  return new Error(`${message}: ${describe(handlerError)}; secondary failure: ${describe(secondaryError)}`, {
    cause: { handlerError, secondaryError },
  });
}

function decimalSafeReplacer(_key: string, value: unknown): unknown {
  if (value && typeof value === "object") {
    const candidate = value as { toFixed?: unknown; toString?: unknown };
    if (typeof candidate.toFixed === "function" && typeof candidate.toString === "function") {
      return Number(String(candidate.toString()));
    }
  }
  return value;
}
