import dotenv from "dotenv";
import { isProductionEnvironment, resolveRuntimeConfig } from "./config/runtime.js";

// Production is configured through injected environment variables. Skipping
// .env there makes missing secrets fail fast instead of silently falling back
// to a file that ships with the repository.
if (!isProductionEnvironment()) dotenv.config();

const runtime = resolveRuntimeConfig();

export const config = {
  port: runtime.port,
  jwtSecret: runtime.jwtSecret,
  jwtRefreshSecret: runtime.jwtRefreshSecret,
  corsOrigin: runtime.corsOrigin,
  databaseUrl: runtime.databaseUrl,
  mail: runtime.mail,
};
