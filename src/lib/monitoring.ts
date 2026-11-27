import { randomUUID } from "node:crypto";
import { sanitizeForStorage } from "../nest/common/sensitive-data.js";

/**
 * Minimal Sentry-compatible error reporter using only `fetch`.
 * Intentionally dependency-free: if SENTRY_DSN is absent the app behaves
 * exactly as before, and a Sentry outage never affects billing requests.
 */

interface DsnTarget {
  endpoint: string;
  publicKey: string;
  projectId: string;
}

let cachedTarget: DsnTarget | null | undefined;

function dsnTarget(): DsnTarget | null {
  if (cachedTarget !== undefined) return cachedTarget;
  const raw = process.env.SENTRY_DSN;
  if (!raw) {
    cachedTarget = null;
    return null;
  }
  try {
    const url = new URL(raw);
    const publicKey = url.username;
    const projectId = url.pathname.replace(/^\//, "").replace(/\/$/, "");
    if (!publicKey || !projectId || !url.hostname) throw new Error("invalid DSN");
    cachedTarget = {
      publicKey,
      projectId,
      endpoint: `${url.protocol}//${url.host}/api/${projectId}/envelope/`,
    };
  } catch {
    cachedTarget = null;
  }
  return cachedTarget;
}

/** Only these allowlisted fields are ever sent. Never pass req.body/headers here. */
export interface CaptureContext {
  service?: string;
  route?: string;
  method?: string;
  requestId?: string;
  operation?: string;
  code?: string;
  status?: number;
}

export function isMonitoringEnabled(): boolean {
  return dsnTarget() !== null;
}

export function newRequestId(): string {
  return randomUUID();
}

export function captureException(error: unknown, context: CaptureContext = {}): void {
  const target = dsnTarget();
  if (!target) return;
  const err = error instanceof Error ? error : new Error(String(error));
  const eventId = randomUUID().replace(/-/g, "");
  const event = {
    event_id: eventId,
    timestamp: new Date().toISOString(),
    level: "error",
    platform: "node",
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || "production",
    release: process.env.SENTRY_RELEASE || undefined,
    server_name: context.service,
    exception: {
      values: [{ type: err.name, value: err.message, stacktrace: { frames: [] } }],
    },
    tags: {
      service: context.service,
      operation: context.operation,
      http_method: context.method,
      status_code: context.status,
      code: context.code,
    },
    extra: {
      route: context.route ? sanitizeForStorage(context.route) : undefined,
      request_id: context.requestId,
    },
    request: context.route ? { url: sanitizeForStorage(context.route), method: context.method } : undefined,
  };
  const envelope = [
    JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString() }),
    JSON.stringify({ type: "event", content_type: "application/json" }),
    JSON.stringify(event),
  ].join("\n");

  void fetch(target.endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/x-sentry-envelope",
      "x-sentry-auth": `Sentry sentry_key=${target.publicKey}, sentry_version=7`,
    },
    body: envelope,
  }).catch(() => {
    // Reporting must never become a failure source for the POS.
  });
}
