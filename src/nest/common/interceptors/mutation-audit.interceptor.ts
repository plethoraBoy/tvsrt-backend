import { CallHandler, ExecutionContext, Inject, Injectable, NestInterceptor } from "@nestjs/common";
import { Observable, tap } from "rxjs";
import { logStructured } from "../../../lib/structured-logger.js";
import { redactSensitiveText } from "../sensitive-data.js";
import { AuditService, type AuditContext } from "../../audit/audit.service";

const MUTATIONS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
// Auth events already record their own detailed audit rows; health checks and
// reading the audit log must never generate recursive rows.
const SKIP_PREFIXES = ["/api/auth", "/api/audit", "/health", "/docs"];

interface AuditRequest {
  id?: string;
  method?: string;
  originalUrl?: string;
  url?: string;
  user?: { id?: string; branchId?: string | null };
  params?: Record<string, unknown>;
  body?: unknown;
  query?: unknown;
}

interface AuditResponse {
  statusCode?: number;
}

export interface MutationAuditEvent {
  action: string;
  entity: string;
  entityId: string | null;
  details: Record<string, unknown>;
  context: AuditContext;
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

function bodyKeys(body: unknown): string[] {
  if (!body || typeof body !== "object" || Array.isArray(body)) return [];
  return Object.keys(body as Record<string, unknown>)
    .filter((key) => !/password|secret|token|authorization|cookie|card|cvv|cvc/i.test(key))
    .sort();
}

/**
 * Pure event builder so the redaction boundaries can be unit-tested without a
 * database. Only keys and identifiers are persisted; never field values.
 */
export function buildMutationAuditEvent(
  request: AuditRequest,
  statusCode: number,
  error?: unknown,
): MutationAuditEvent {
  const path = (request.originalUrl ?? request.url ?? "").split("?")[0];
  const segments = path.replace(/^\/+/, "").split("/");
  if (segments[0] === "api") segments.shift();
  const entity = segments[0]?.replace(/[^a-z0-9]/gi, "") || "unknown";
  const params = request.params ?? {};
  const body = request.body;
  const entityId = firstString(
    params.id,
    params.key,
    params.resourceId,
    body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>).id : null,
  );
  const errorInfo =
    error && typeof error === "object"
      ? {
          code: firstString((error as { code?: unknown }).code, (error as { name?: unknown }).name),
          message: redactSensitiveText(firstString((error as { message?: unknown }).message) ?? "") || null,
        }
      : null;

  return {
    action: `${(request.method ?? "UNKNOWN").toLowerCase()}.${entity}${statusCode >= 400 ? ".failed" : ""}`,
    entity,
    entityId,
    details: {
      method: request.method,
      path,
      statusCode,
      requestId: request.id ?? null,
      bodyKeys: bodyKeys(body),
      queryKeys: request.query && typeof request.query === "object" ? Object.keys(request.query).sort() : [],
      ...(errorInfo ? { error: errorInfo } : {}),
    },
    context: {
      userId: request.user?.id ?? null,
      branchId: request.user?.branchId ?? null,
      transactionRef: request.id ?? null,
      ip: null,
      userAgent: null,
    },
  };
}

/** Generic backstop for write endpoints that do not call AuditService directly. */
@Injectable()
export class MutationAuditInterceptor implements NestInterceptor {
  // tsx/esbuild do not emit design:paramtypes, so the dependency must be explicit.
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType<"http">() !== "http") return next.handle();
    const http = context.switchToHttp();
    const request = http.getRequest<AuditRequest>();
    const response = http.getResponse<AuditResponse>();
    const path = (request.originalUrl ?? request.url ?? "").split("?")[0];
    const method = (request.method ?? "").toUpperCase();
    if (!MUTATIONS.has(method) || SKIP_PREFIXES.some((prefix) => path.startsWith(prefix))) return next.handle();

    return next.handle().pipe(
      tap({
        next: () => void this.record(buildMutationAuditEvent(request, response.statusCode ?? 200)),
        error: (error: unknown) =>
          void this.record(
            buildMutationAuditEvent(
              request,
              typeof error === "object" && error !== null && "status" in error
                ? Number((error as { status?: unknown }).status) || 500
                : 500,
              error,
            ),
          ),
      }),
    );
  }

  private async record(event: MutationAuditEvent): Promise<void> {
    try {
      await this.audit.record(event.action, event.entity, event.entityId, event.details, event.context);
    } catch (error) {
      logStructured({
        level: "error",
        message: "audit.write.failed",
        requestId: event.context.transactionRef ?? undefined,
        error,
      });
    }
  }
}
