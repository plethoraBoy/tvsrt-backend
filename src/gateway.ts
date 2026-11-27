import "reflect-metadata";
import express from "express";
import cors from "cors";
import { createServer } from "http";
import { config } from "./config.js";
import { resolveCorsOrigins } from "./config/runtime.js";
import { initSocket } from "./lib/socket.js";
import { registerGracefulShutdown } from "./lib/graceful-shutdown.js";
import { createNestApp } from "./nest/main.js";

/**
 * Public Express service entrypoint.
 *
 * The full domain API remains in the Nest application, which is mounted as a
 * service behind this Express gateway. Socket.IO is initialized once on the
 * shared public server so service emissions reach gateway clients.
 */
export async function createGateway() {
  const nestApp = await createNestApp({ initSocketServer: false });
  await nestApp.init();
  const gateway = express();

  gateway.disable("x-powered-by");
  // Express sits directly behind Render's proxy; trust exactly one hop so the
  // rate limiter sees the real client address (override with TRUST_PROXY).
  gateway.set("trust proxy", process.env.TRUST_PROXY ?? (process.env.NODE_ENV === "production" ? "1" : false));
  gateway.use(cors({ origin: resolveCorsOrigins(), credentials: true }));
  gateway.get("/health", (_req, res) => res.json({ status: "ok" }));
  gateway.use(nestApp.getHttpAdapter().getInstance());

  const server = createServer(gateway);
  server.requestTimeout = 30_000;
  server.headersTimeout = 35_000;
  const io = initSocket(server, resolveCorsOrigins());

  return { gateway, server, nestApp, io };
}

if (require.main === module) {
  createGateway()
    .then(({ server, io, nestApp }) => {
      const listening = server.listen(config.port, () => {
        console.log(`Express gateway listening on http://localhost:${config.port}`);
      });
      registerGracefulShutdown({ server: listening, io, close: () => nestApp.close() });
      return listening;
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
