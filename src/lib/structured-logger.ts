import { safeLogMessage } from "../nest/common/sensitive-data.js";

export type StructuredLogLevel = "info" | "warn" | "error";

export interface StructuredLogEntry {
  level: StructuredLogLevel;
  message: string;
  requestId?: string;
  service?: string;
  method?: string;
  route?: string;
  statusCode?: number;
  durationMs?: number;
  [field: string]: unknown;
}

/**
 * Single-line JSON logs with redacted message text. Correlation IDs are
 * accepted only when they already passed the request-ID header validation in
 * main.ts; callers must not pass raw headers or bodies here.
 */
export function formatStructuredLog(entry: StructuredLogEntry): string {
  const safeEntry: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entry)) {
    if (value === undefined) continue;
    if (key === "message") safeEntry[key] = safeLogMessage(value);
    else if (value instanceof Error) safeEntry[key] = safeLogMessage(value, 1000);
    else if (typeof value === "string") safeEntry[key] = safeLogMessage(value, 200);
    else safeEntry[key] = value;
  }
  return JSON.stringify({ ts: new Date().toISOString(), ...safeEntry });
}

export function logStructured(entry: StructuredLogEntry): void {
  const line = formatStructuredLog(entry);
  if (entry.level === "error") console.error(line);
  else if (entry.level === "warn") console.warn(line);
  else console.log(line);
}
