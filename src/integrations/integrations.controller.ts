import { Body, Controller, Delete, ForbiddenException, Get, Header, Inject, Param, Post, Put, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Public } from "../nest/common/decorators/public.decorator";
import { CurrentUser, type AuthenticatedUser } from "../nest/common/decorators/current-user.decorator";
import { Permissions } from "../nest/common/decorators/permissions.decorator";
import { parseBody } from "../nest/common/input-validation";
import { PERMISSIONS } from "../nest/common/permissions";
import {
  assertNoSecretValues,
  integrationConnectionCreateSchema,
  integrationConnectionUpdateSchema,
  integrationLogQuerySchema,
} from "./connections.schemas.js";
import { IntegrationConnectionsService } from "./integration-connections.service.js";
import { IntegrationsService } from "./integrations.service.js";

type RawBodyRequest = Request & { rawBody?: string };

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function firstString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function whatsappEventId(body: unknown): string | undefined {
  const root = asRecord(body);
  for (const entry of Array.isArray(root?.entry) ? root.entry : []) {
    const entryRecord = asRecord(entry);
    for (const change of Array.isArray(entryRecord?.changes) ? entryRecord.changes : []) {
      const changeRecord = asRecord(change);
      const value = asRecord(changeRecord?.value);
      const messages = Array.isArray(value?.messages) ? value.messages : [];
      const statuses = Array.isArray(value?.statuses) ? value.statuses : [];
      for (const item of [...messages, ...statuses]) {
        const id = firstString(asRecord(item)?.id);
        if (id) return id;
      }
    }
  }
  return undefined;
}

function paymentEventId(body: unknown): string | undefined {
  const root = asRecord(body);
  return firstString(root?.eventId) ?? firstString(root?.id) ?? firstString(asRecord(root?.event)?.id);
}

@ApiTags("integrations")
@ApiBearerAuth()
@Controller("integrations")
export class IntegrationsController {
  constructor(
    @Inject(IntegrationsService) private readonly service: IntegrationsService,
    @Inject(IntegrationConnectionsService) private readonly connections: IntegrationConnectionsService
  ) {}

  /** Secret-free status for administrators; never exposes credentials. */
  @Get("status")
  @Permissions(PERMISSIONS.settings.view)
  status() {
    return this.service.status();
  }

  @Get("connections")
  @Permissions(PERMISSIONS.settings.view)
  listConnections(@Query("branchId") branchId: string | undefined, @CurrentUser() user?: AuthenticatedUser) {
    return this.connections.list(user, branchId);
  }

  @Post("connections")
  @Permissions(PERMISSIONS.settings.manage)
  createConnection(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    assertNoSecretValues(body);
    return this.connections.create(parseBody(integrationConnectionCreateSchema, body), user);
  }

  @Put("connections/:id")
  @Permissions(PERMISSIONS.settings.manage)
  updateConnection(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    assertNoSecretValues(body);
    return this.connections.update(id, parseBody(integrationConnectionUpdateSchema, body), user);
  }

  @Delete("connections/:id")
  @Permissions(PERMISSIONS.settings.manage)
  removeConnection(@Param("id") id: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.connections.remove(id, user);
  }

  @Post("connections/:id/sync")
  @Permissions(PERMISSIONS.settings.manage)
  syncConnection(@Param("id") id: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.connections.sync(id, user);
  }

  @Get("logs")
  @Permissions(PERMISSIONS.settings.view)
  logs(@Query() query: unknown, @CurrentUser() user?: AuthenticatedUser) {
    return this.connections.logs(user, parseBody(integrationLogQuerySchema, query));
  }

  /** WhatsApp subscription handshake. */
  @Public()
  @Get("webhooks/whatsapp")
  @Header("Content-Type", "text/plain")
  whatsappChallenge(
    @Query("hub.mode") directMode: unknown,
    @Query("hub.verify_token") directToken: unknown,
    @Query("hub.challenge") directChallenge: unknown,
    @Query() query: Record<string, unknown>
  ): string {
    const nested = asRecord(query.hub) ?? {};
    const challenge = this.service.verifyWhatsAppChallenge(
      directMode ?? nested.mode,
      directToken ?? nested.verify_token,
      directChallenge ?? nested.challenge
    );
    if (!challenge) throw new ForbiddenException("Invalid webhook verification token");
    return challenge;
  }

  /**
   * Verified events are acknowledged and deduplicated only. There is no
   * business effect until a real provider adapter and reconciliation flow are
   * implemented.
   */
  @Public()
  @Post("webhooks/whatsapp")
  whatsappWebhook(@Req() request: RawBodyRequest) {
    const signature = request.headers["x-hub-signature-256"];
    this.service.verifyWebhookSignature(
      "whatsapp",
      request.rawBody ?? "",
      Array.isArray(signature) ? signature[0] : signature,
      whatsappEventId(request.body),
      request
    );
    const duplicate = !this.service.claimEvent("whatsapp", whatsappEventId(request.body), request);
    return { received: true, duplicate, applied: false };
  }

  @Public()
  @Post("webhooks/payments")
  paymentWebhook(@Req() request: RawBodyRequest) {
    const signature =
      request.headers["x-payments-signature"] ??
      request.headers["x-razorpay-signature"] ??
      request.headers["stripe-signature"];
    this.service.verifyWebhookSignature(
      "payments",
      request.rawBody ?? "",
      Array.isArray(signature) ? signature[0] : signature,
      paymentEventId(request.body),
      request
    );
    const duplicate = !this.service.claimEvent("payments", paymentEventId(request.body), request);
    return { received: true, duplicate, applied: false };
  }
}
