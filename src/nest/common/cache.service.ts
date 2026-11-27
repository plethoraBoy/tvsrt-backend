import { Inject, Injectable } from "@nestjs/common";
import { decimalReplacer } from "./money";
import { RedisService } from "./redis.service";

/** Short TTL for read-only catalogue responses; staleness is bounded to <1 min. */
export const READ_CACHE_TTL_SECONDS = 45;

/**
 * Deterministic cache-key fragment. Query parameters arrive as strings, but
 * normalising through JSON keeps the key stable for repeated requests that
 * supply the same filters in a different order.
 */
export function stableCacheKey(params: Record<string, unknown>): string {
  return Object.keys(params)
    .sort()
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(JSON.stringify(params[key] ?? null) ?? "null")}`)
    .join("&");
}

/**
 * Small read-through cache for non-user-specific GET results only.
 *
 * Redis is optional; RedisService already falls back to an in-process Map.
 * A per-namespace generation counter makes invalidation O(1): writes bump the
 * generation, so every key from the previous generation becomes unreachable
 * instead of requiring a scan/delete. Old entries simply expire via their TTL.
 */
@Injectable()
export class ReadCacheService {
  constructor(@Inject(RedisService) private readonly redis: RedisService) {}

  async getOrSet<T>(
    namespace: string,
    key: string,
    loader: () => Promise<T>,
    ttlSeconds: number = READ_CACHE_TTL_SECONDS
  ): Promise<T> {
    const generation = await this.readGeneration(namespace);
    const cacheKey = `readcache:${namespace}:g${generation}:${key}`;

    try {
      const cached = await this.redis.get(cacheKey);
      if (cached !== null) return JSON.parse(cached) as T;
    } catch {
      // A cache failure must never turn a successful read into an API error.
    }

    const value = await loader();
    try {
      // decimalReplacer matches the HTTP JSON replacer in main.ts, so a cache
      // hit produces exactly the same body shape as a fresh Prisma read.
      await this.redis.set(cacheKey, JSON.stringify(value, decimalReplacer), ttlSeconds);
    } catch {
      // Same reasoning as above: cache writes are best-effort.
    }
    return value;
  }

  /** Bump the generation so every previously cached value in the namespace is skipped. */
  async invalidate(namespace: string): Promise<void> {
    const next = (await this.readGeneration(namespace)) + 1;
    try {
      await this.redis.set(this.generationKey(namespace), String(next));
    } catch {
      // If the cache is unavailable there is nothing stale to invalidate.
    }
    this.redis.pruneExpired();
  }

  private generationKey(namespace: string): string {
    return `readcache:${namespace}:generation`;
  }

  private async readGeneration(namespace: string): Promise<number> {
    try {
      const raw = await this.redis.get(this.generationKey(namespace));
      const value = Number(raw);
      return Number.isInteger(value) && value >= 0 ? value : 0;
    } catch {
      return 0;
    }
  }
}
