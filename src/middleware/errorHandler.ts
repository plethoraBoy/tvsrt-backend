import { HttpStatus } from "@nestjs/common";
import type { Request, Response, NextFunction } from "express";
import {
  codeForStatus,
  resolveRequestLocale,
  translate,
  type Locale,
  type LocaleRequest,
} from "../nest/common/i18n.js";
import { redactSensitiveText, safeLogMessage } from "../nest/common/sensitive-data.js";

const CATALOG_KEY = /^(api|validation|receipt|reports|hardware|desktop)\.[A-Za-z0-9_.-]+$/u;

function localizedDetail(locale: Locale, code: ReturnType<typeof codeForStatus>, detail: unknown): string {
  const text = typeof detail === "string" ? detail : "";
  if (CATALOG_KEY.test(text)) {
    const translated = translate(locale, text);
    if (translated !== text) return translated;
  }
  return translate(locale, `api.errors.${code}`);
}

/**
 * Last-resort Express error middleware. Emits the same stable envelope as the
 * Nest global filter and never exposes raw error text, stacks or credentials.
 */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const status =
    typeof (err as { status?: unknown })?.status === "number" &&
    (err as { status: number }).status >= 400 &&
    (err as { status: number }).status < 600
      ? (err as { status: number }).status
      : 500;
  const code = codeForStatus(status);
  const locale = resolveRequestLocale(req as unknown as LocaleRequest);
  const path = redactSensitiveText(req.originalUrl ?? req.url);

  // One line, redacted, no stack trace and no request body.
  console.error(`${req.method} ${safeLogMessage(path, 200)} ${safeLogMessage(err, 500)}`);

  if (res.headersSent) return;
  const message = localizedDetail(locale, code, (err as { message?: unknown })?.message);
  res.status(status).json({
    statusCode: status,
    code,
    message,
    error: HttpStatus[status],
    path,
    timestamp: new Date().toISOString(),
  });
}
