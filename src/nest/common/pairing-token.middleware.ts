import { timingSafeEqual } from "node:crypto";
import type { NestMiddleware } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import { resolveRequestLocale, translate, type LocaleRequest } from "./i18n";
import { redactSensitiveText } from "./sensitive-data";

/**
 * Optional shared-secret gate for paired mobile POS installs.
 *
 * Enforcement is entirely driven by POS_PAIRING_TOKEN: when it is unset (or
 * blank) every request passes through, so existing web/desktop and local dev
 * behaviour is untouched. The header is checked with a constant-time compare.
 */

export function isPairingProtectedPath(path: string, globalPrefix: string = "api"): boolean {
  const prefix = `/${globalPrefix.replace(/^\/+|\/+$/g, "")}`;
  const clean = (path || "").split("?")[0];
  if (clean !== prefix && !clean.startsWith(`${prefix}/`)) return false;
  // Password recovery must remain reachable from a device that has not paired yet.
  const resetPrefix = `${prefix}/auth/password-reset/`;
  if (clean === resetPrefix.slice(0, -1) || clean.startsWith(resetPrefix)) return false;
  return true;
}

export function pairingTokenMatches(provided: string | string[] | undefined, expected: string): boolean {
  if (typeof provided !== "string" || provided.length === 0 || expected.length === 0) return false;
  const candidate = Buffer.from(provided, "utf8");
  const secret = Buffer.from(expected, "utf8");
  if (candidate.length !== secret.length) return false;
  return timingSafeEqual(candidate, secret);
}

export class PairingTokenMiddleware implements NestMiddleware {
  constructor(
    private readonly configuredToken: string | undefined,
    private readonly globalPrefix: string = "api"
  ) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const expected = this.configuredToken?.trim();
    if (!expected || !isPairingProtectedPath(req.path ?? "", this.globalPrefix)) {
      next();
      return;
    }

    if (pairingTokenMatches(req.headers["x-pairing-token"], expected)) {
      next();
      return;
    }

    // Match the global AllExceptionsFilter envelope exactly, with a stable
    // machine-readable code that mobile can act on without parsing text.
    const locale = resolveRequestLocale(req as unknown as LocaleRequest);
    res.status(401).json({
      statusCode: 401,
      code: "pairing.invalid",
      message: translate(locale, "api.errors.unauthorized"),
      error: "Unauthorized",
      path: redactSensitiveText(req.originalUrl || req.url || ""),
      requestId: (req as Request & { id?: string }).id,
      timestamp: new Date().toISOString(),
    });
  }
}
