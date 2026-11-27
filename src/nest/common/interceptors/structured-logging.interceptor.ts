import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import { Observable, tap } from "rxjs";
import { logStructured } from "../../../lib/structured-logger.js";

interface LoggableRequest {
  id?: string;
  method?: string;
  originalUrl?: string;
  url?: string;
}

interface LoggableResponse {
  statusCode?: number;
}

/** One redacted JSON line per completed HTTP request, including failures. */
@Injectable()
export class StructuredLoggingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType<"http">() !== "http") return next.handle();
    const http = context.switchToHttp();
    const request = http.getRequest<LoggableRequest>();
    const response = http.getResponse<LoggableResponse>();
    const started = Date.now();
    const route = (request.originalUrl ?? request.url ?? "").split("?")[0];

    return next.handle().pipe(
      tap({
        next: () => {
          logStructured({
            level: "info",
            message: "http.request",
            requestId: request.id,
            method: request.method,
            route,
            statusCode: response.statusCode ?? 200,
            durationMs: Date.now() - started,
          });
        },
        error: (error: unknown) => {
          const statusCode =
            typeof error === "object" && error !== null && "status" in error
              ? Number((error as { status?: unknown }).status) || 500
              : 500;
          logStructured({
            level: statusCode >= 500 ? "error" : "warn",
            message: "http.request.failed",
            requestId: request.id,
            method: request.method,
            route,
            statusCode,
            durationMs: Date.now() - started,
            error,
          });
        },
      }),
    );
  }
}
