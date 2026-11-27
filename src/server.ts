import { createServer } from "http";
import { app } from "./app.js";
import { config } from "./config.js";
import { resolveCorsOrigins } from "./config/runtime.js";
import { initSocket } from "./lib/socket.js";

// The legacy Express API duplicates the Nest /api surface but has weaker
// authorization. It is kept for local compatibility/tests only and is never a
// production entrypoint unless an operator explicitly opts in for a migration.
if (process.env.NODE_ENV === "production" && process.env.ALLOW_LEGACY_API !== "true") {
  throw new Error(
    "Legacy Express API is disabled in production. Use the gateway (npm start) instead; " +
      "set ALLOW_LEGACY_API=true only for a controlled, time-boxed migration.",
  );
}

const httpServer = createServer(app);
initSocket(httpServer, resolveCorsOrigins());

httpServer.listen(config.port, () => {
  console.log(`POS backend running on http://localhost:${config.port}`);
});