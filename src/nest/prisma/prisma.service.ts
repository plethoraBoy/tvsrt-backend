import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { resolveDatabaseUrl } from "../../config/runtime.js";

const globalForPrisma = globalThis as unknown as { nestPrisma?: PrismaClient };

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const databaseUrl = resolveDatabaseUrl();
    super({
      ...(databaseUrl ? { datasourceUrl: databaseUrl } : {}),
      log: process.env.NODE_ENV === "test" ? ["error"] : ["error", "warn"],
    });
    if (process.env.NODE_ENV !== "production") globalForPrisma.nestPrisma = this;
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
