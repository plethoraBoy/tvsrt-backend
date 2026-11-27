import { Inject, Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

type RedisLike = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ...args: unknown[]): Promise<unknown>;
  del(key: string): Promise<unknown>;
  quit(): Promise<unknown>;
  on(event: string, listener: (error?: unknown) => void): unknown;
};

interface MemoryEntry {
  value: string;
  expiresAt?: number;
}

/** Redis is optional: without REDIS_URL an in-process Map is used. */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly memory = new Map<string, MemoryEntry>();
  private client: RedisLike | null = null;

  constructor(@Inject(ConfigService) config: ConfigService) {
    const url = config.get<string>("redisUrl");
    if (url) {
      try {
        // Loaded lazily so installations without the optional ioredis package still boot.
        const Redis = require("ioredis") as new (url: string) => RedisLike;
        this.client = new Redis(url);
        this.client.on("error", (error) => this.logger.warn(`Redis error: ${String(error)}`));
      } catch {
        this.logger.warn("REDIS_URL set but ioredis is unavailable; using in-memory cache");
      }
    }
  }

  /** Purge expired in-memory entries; Redis entries expire via its own TTL. */
  pruneExpired(): void {
    if (this.client) return;
    const now = Date.now();
    for (const [key, entry] of this.memory) {
      if (entry.expiresAt !== undefined && entry.expiresAt <= now) this.memory.delete(key);
    }
  }

  async get(key: string): Promise<string | null> {
    if (this.client) return this.client.get(key);
    this.pruneExpired();
    return this.memory.get(key)?.value ?? null;
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (this.client) {
      await (ttlSeconds && ttlSeconds > 0
        ? this.client.set(key, value, "EX", ttlSeconds)
        : this.client.set(key, value));
      return;
    }
    this.pruneExpired();
    const expiresAt = ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : undefined;
    this.memory.set(key, { value, expiresAt });
  }

  async del(key: string): Promise<void> {
    if (this.client) await this.client.del(key);
    else this.memory.delete(key);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) await this.client.quit().catch(() => undefined);
  }
}
