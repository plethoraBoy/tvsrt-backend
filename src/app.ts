import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import { resolveCorsOrigins } from "./config/runtime.js";
import { errorHandler } from "./middleware/errorHandler.js";

export const app = express();
// Prisma Decimal fields serialize to strings by default. Keep the legacy
// Express API numeric while the Nest app exposes exact decimal values.
function toLegacyJson(value: unknown, seen = new WeakSet<object>()): any {
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Date) return value;
  if (seen.has(value as object)) return value;
  seen.add(value as object);
  const candidate = value as { toFixed?: unknown; toString?: unknown };
  if (typeof candidate.toFixed === "function" && typeof candidate.toString === "function") {
    return Number(String(candidate.toString()));
  }
  if (Array.isArray(value)) return value.map((entry) => toLegacyJson(entry, seen));
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) result[key] = toLegacyJson(entry, seen);
  return result;
}
app.use((_req, res, next) => {
  const json = res.json.bind(res);
  res.json = ((body: unknown) => json(toLegacyJson(body))) as typeof res.json;
  next();
});
app.use(helmet());
app.use(cors({ origin: resolveCorsOrigins(), credentials: true }));
app.use(express.json({ limit: "10mb" }));
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));
app.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 1000 }));
// Stricter limit on authentication endpoints to slow brute-force attempts.
app.use("/api/auth", rateLimit({ windowMs: 15 * 60 * 1000, max: 10 }));

app.get("/health", (_req, res) => res.json({ status: "ok" }));

import { registerRoutes } from "./routes/index.js";
registerRoutes(app);
app.use(errorHandler);