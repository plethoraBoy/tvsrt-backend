import { PrismaClient } from "@prisma/client";
import { resolveDatabaseUrl } from "../config/runtime.js";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

// Pass the resolved URL explicitly so PostgreSQL deployments honour POSTGRES_URL
// while SQLite tests keep using the DATABASE_URL set by Vitest.
const databaseUrl = resolveDatabaseUrl();
export const prisma = globalForPrisma.prisma ?? new PrismaClient(databaseUrl ? { datasourceUrl: databaseUrl } : undefined);

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;