import type { Server } from "node:http";
import type { Server as SocketServer } from "socket.io";

interface ShutdownOptions {
  server: Server;
  io?: SocketServer | null;
  /** Application-level cleanup (Nest `app.close()` disconnects Prisma/Redis). */
  close?: () => Promise<void> | void;
}

/**
 * Close listeners, HTTP connections and application resources on SIGTERM/SIGINT.
 * Render sends SIGTERM on redeploy/scale-down; without this, Prisma/Redis
 * cleanup hooks may never run and in-flight billing requests are cut off.
 */
export function registerGracefulShutdown({ server, io, close }: ShutdownOptions): () => void {
  let shuttingDown = false;

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[shutdown] received ${signal}; closing server`);

    const forceExit = setTimeout(() => {
      console.error("[shutdown] timed out waiting for clean shutdown; forcing exit");
      process.exit(1);
    }, 15_000);
    forceExit.unref?.();

    try {
      io?.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      server.closeIdleConnections?.();
      await close?.();
      clearTimeout(forceExit);
      console.log("[shutdown] clean shutdown complete");
      process.exit(0);
    } catch (error) {
      clearTimeout(forceExit);
      console.error("[shutdown] error during shutdown", error);
      process.exit(1);
    }
  };

  const onSigterm = () => void shutdown("SIGTERM");
  const onSigint = () => void shutdown("SIGINT");
  process.once("SIGTERM", onSigterm);
  process.once("SIGINT", onSigint);

  return () => {
    process.off("SIGTERM", onSigterm);
    process.off("SIGINT", onSigint);
  };
}
