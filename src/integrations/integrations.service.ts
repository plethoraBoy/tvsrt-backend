import { createHmac, timingSafeEqual } from "node:crypto";
import { Inject, Injectable, Optional, UnauthorizedException } from "@nestjs/common";
import type { Request } from "express";
import {
  integrationStatus,
  type IntegrationFrameworkConfig,
  type IntegrationStatus,
} from "../config/integrations.js";
import { AuditService, type AuditContext } from "../nest/audit/audit.service.js";
import { createIntegrationAdapters, type IntegrationAdapters } from "./adapters.js";
import { IntegrationConnectionsService } from "./integration-connections.service.js";

export const INTEGRATION_CONFIG = Symbol("INTEGRATION_CONFIG");
export const INTEGRATION_ADAPTERS = Symbol("INTEGRATION_ADAPTERS");

type WebhookProvider = "whatsapp" | "payments";

interface DedupEntry {
  expiresAt: number;
}

@Injectable()
export class IntegrationsService {
  private readonly seenEvents = new Map<string, DedupEntry>();
  private readonly adaptersValue: IntegrationAdapters;

  constructor(
    @Inject(INTEGRATION_CONFIG) private readonly config: IntegrationFrameworkConfig,
    @Inject(AuditService) private readonly audit: AuditService,
    // Optional keeps the standalone webhook unit tests dependency-free while
    // the Nest module still records queryable integration log rows.
    @Optional() @Inject(IntegrationConnectionsService) private readonly connections?: IntegrationConnectionsService
  ) {
    this.adaptersValue = createIntegrationAdapters(config);
  }

  get adapters(): IntegrationAdapters {
    return this.adaptersValue;
  }

  status(): IntegrationStatus {
    return integrationStatus(this.config);
  }

  /** WhatsApp GET challenge. Returns undefined when verification fails. */
  verifyWhatsAppChallenge(mode: unknown, token: unknown, challenge: unknown): string | undefined {
    const expected = this.config.whatsapp.webhookVerifyToken;
    if (!expected || mode !== "subscribe" || typeof challenge !== "string" || !challenge) return undefined;
    if (!safeEqual(String(token ?? ""), expected)) return undefined;
    return challenge;
  }

  /**
   * Verifies a provider signature against raw request bytes. No business state
   * is changed here; callers must still validate event semantics before use.
   */
  verifyWebhookSignature(
    provider: WebhookProvider,
    rawBody: string,
    signatureHeader: string | undefined,
    eventId: string | undefined,
    request: Request
  ): void {
    const secret = provider === "whatsapp" ? this.config.whatsapp.appSecret : this.config.payments.webhookSecret;
    if (!secret || !signatureHeader || !rawBody) {
      this.auditFailure(provider, eventId, request, "missing_signature_or_secret");
      throw new UnauthorizedException("Integration webhook is not configured or is missing a signature");
    }

    let valid = false;
    if (provider === "whatsapp") {
      valid = verifySha256Prefix(signatureHeader, rawBody, secret);
    } else {
      valid = verifyPaymentSignature(signatureHeader, rawBody, secret, this.config.payments.webhookToleranceSeconds);
    }

    if (!valid) {
      this.auditFailure(provider, eventId, request, "invalid_signature");
      throw new UnauthorizedException("Invalid integration webhook signature");
    }
  }

  /** Returns true only the first time a provider event id is seen. */
  claimEvent(provider: WebhookProvider, eventId: string | undefined, request: Request): boolean {
    const id = eventId?.trim();
    if (!id) {
      this.auditFailure(provider, undefined, request, "missing_event_id");
      throw new UnauthorizedException("Webhook event id is required");
    }
    this.pruneExpired();
    const key = `${provider}:${id}`;
    if (this.seenEvents.has(key)) return false;
    this.seenEvents.set(key, {
      expiresAt: Date.now() + this.config.eventDedupTtlSeconds * 1000,
    });
    void this.auditRecord("integration.webhook.accepted", provider, id, request, { outcome: "accepted" });
    return true;
  }

  auditFailure(
    provider: WebhookProvider,
    eventId: string | undefined,
    request: Request,
    reason: string
  ): void {
    if (!this.config.auditEnabled) return;
    void this.auditRecord("integration.webhook.rejected", provider, eventId ?? null, request, {
      outcome: "rejected",
      reason,
    });
  }

  private async auditRecord(
    action: string,
    provider: WebhookProvider,
    entityId: string | null,
    request: Request,
    details: Record<string, unknown>
  ): Promise<void> {
    try {
      const context: AuditContext = {
        userId: null,
        ip: request.ip ?? null,
        userAgent: request.headers["user-agent"] ?? null,
      };
      await this.audit.record(action, `integration:${provider}`, entityId, details, context);
      if (this.connections) {
        // Mirrored into IntegrationLog so /api/integrations/logs can surface
        // real webhook outcomes for operators. No payload or signature is kept.
        const status = details.outcome === "rejected" ? "REJECTED" : "ACCEPTED";
        const reason = typeof details.reason === "string" ? details.reason : status;
        await this.connections.recordWebhookLog(provider, action, status, reason);
      }
    } catch {
      // Auditing must never turn a valid provider callback into a 5xx, but the
      // failure is visible through the rejected/accepted event counters in
      // future outbox tooling. Never log raw payloads or signatures here.
    }
  }

  private pruneExpired(): void {
    const now = Date.now();
    for (const [key, value] of this.seenEvents) {
      if (value.expiresAt <= now) this.seenEvents.delete(key);
    }
  }
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function verifySha256Prefix(header: string, rawBody: string, secret: string): boolean {
  const match = /^sha256=([a-f0-9]{64})$/i.exec(header.trim());
  if (!match) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  return safeEqual(match[1].toLowerCase(), expected);
}

/**
 * Accepts either `sha256=<hex>` or a timestamped `t=<unix>,v1=<hex>` header.
 * Timestamped signatures must be within the configured tolerance.
 */
function verifyPaymentSignature(header: string, rawBody: string, secret: string, toleranceSeconds: number): boolean {
  const trimmed = header.trim();
  const timestamped = /^t=(\d+),v1=([a-f0-9]{64})$/i.exec(trimmed);
  if (timestamped) {
    const timestamp = Number(timestamped[1]);
    if (!Number.isFinite(timestamp)) return false;
    const ageSeconds = Math.abs(Date.now() / 1000 - timestamp);
    if (ageSeconds > toleranceSeconds) return false;
    const expected = createHmac("sha256", secret)
      .update(`${timestamp}.${rawBody}`, "utf8")
      .digest("hex");
    return safeEqual(timestamped[2].toLowerCase(), expected);
  }
  return verifySha256Prefix(trimmed, rawBody, secret);
}
