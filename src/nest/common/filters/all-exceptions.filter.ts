import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import type { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import {
  codeForStatus,
  resolveRequestLocale,
  translate,
  type ApiErrorCode,
  type Locale,
  type LocaleRequest,
} from "../i18n";
import { redactSensitiveText, safeLogMessage } from "../sensitive-data";
import { captureException } from "../../../lib/monitoring.js";

export type StableErrorCode = ApiErrorCode;

const CATALOG_KEY = /^(api|validation|receipt|reports|hardware|desktop)\.[A-Za-z0-9_.-]+$/u;

function localMessage(locale: Locale, code: StableErrorCode, raw?: string): string {
  if (raw && CATALOG_KEY.test(raw)) {
    const translated = translate(locale, raw);
    if (translated !== raw) return translated;
  }
  return translate(locale, `api.errors.${code}`);
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();
    const locale = resolveRequestLocale(request as unknown as LocaleRequest);
    const path = redactSensitiveText(request.url);
    const requestId = (request as Request & { id?: string }).id;

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: StableErrorCode = "internal";
    let message: string | string[] = localMessage(locale, "internal");
    let logMessage = message;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = codeForStatus(status);
      const payload = exception.getResponse();
      const raw = typeof payload === "string" ? payload : (payload as { message?: string | string[] }).message ?? exception.message;
      if (Array.isArray(raw)) {
        logMessage = safeLogMessage(raw.join("; "));
        // Validation arrays remain human-readable with a stable validation code.
        code = "validationFailed";
        message = raw;
      } else {
        logMessage = safeLogMessage(raw ?? exception.message);
        message = localMessage(locale, code, raw);
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === "P2025") {
        status = HttpStatus.NOT_FOUND;
        code = "notFound";
      } else if (exception.code === "P2002") {
        status = HttpStatus.CONFLICT;
        code = "conflict";
      } else if (exception.code === "P2022") {
        status = HttpStatus.SERVICE_UNAVAILABLE;
        code = "dbOutdated";
      }
      logMessage = safeLogMessage(exception);
      message = localMessage(locale, code);
    } else if (exception instanceof Error) {
      logMessage = safeLogMessage(exception);
    }

    if (status >= 500) {
      this.logger.error(`${request.method} ${path} ${logMessage} requestId=${requestId ?? "none"}`);
      captureException(exception, {
        service: process.env.API_SERVICE || "all-api",
        route: path,
        method: request.method,
        requestId,
        operation: "http.request",
        code,
        status,
      });
    }
    response.status(status).json({
      statusCode: status,
      code,
      message,
      error: HttpStatus[status],
      path,
      requestId,
      timestamp: new Date().toISOString(),
    });
  }
}
