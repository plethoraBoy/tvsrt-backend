import { ForbiddenException, Inject, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import type { IntegrationConnection, IntegrationLog } from "@prisma/client";
import { AuditService } from "../nest/audit/audit.service";
import { assertBranchAccess, scopedBranchId } from "../nest/common/branch-scope";
import type { AuthenticatedUser } from "../nest/common/decorators/current-user.decorator";
import { PrismaService } from "../nest/prisma/prisma.service";
import type { IntegrationConnectionInput, IntegrationConnectionPatch, IntegrationLogQuery } from "./connections.schemas";

export interface IntegrationConnectionRecord {
  id: string;
  provider: string;
  displayName: string;
  enabled: boolean;
  status: string;
  endpoint?: string | null;
  secretRef?: string | null;
  lastSyncAt?: string | null;
  lastError?: string | null;
  branchId: string;
  createdAt: string;
  updatedAt: string;
}

export interface IntegrationLogRecord {
  id: string;
  provider: string;
  event: string;
  status: string;
  message: string | null;
  actorId: string | null;
  createdAt: string;
}

interface LogInput {
  provider: string;
  event: string;
  status: string;
  message?: string | null;
  actorId?: string | null;
  branchId?: string | null;
  connectionId?: string | null;
}

@Injectable()
export class IntegrationConnectionsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService
  ) {}

  private requireActor(user: AuthenticatedUser | undefined): AuthenticatedUser {
    if (!user) throw new UnauthorizedException("Unauthorized");
    return user;
  }

  private requireBranch(user: AuthenticatedUser | undefined, requested?: string): string {
    const branchId = scopedBranchId(this.requireActor(user), requested);
    if (!branchId) throw new ForbiddenException("branchId is required for this account");
    return branchId;
  }

  private toRecord(connection: IntegrationConnection): IntegrationConnectionRecord {
    // Explicit allowlist: no secret values, hashes or internal actor columns.
    return {
      id: connection.id,
      provider: connection.provider,
      displayName: connection.displayName,
      enabled: connection.enabled,
      status: connection.status,
      endpoint: connection.endpoint,
      secretRef: connection.secretRef,
      lastSyncAt: connection.lastSyncAt ? connection.lastSyncAt.toISOString() : null,
      lastError: connection.lastError,
      branchId: connection.branchId,
      createdAt: connection.createdAt.toISOString(),
      updatedAt: connection.updatedAt.toISOString(),
    };
  }

  private toLogRecord(log: IntegrationLog): IntegrationLogRecord {
    return {
      id: log.id,
      provider: log.provider,
      event: log.event,
      status: log.status,
      message: log.message,
      actorId: log.actorId,
      createdAt: log.createdAt.toISOString(),
    };
  }

  private async findForUser(id: string, user: AuthenticatedUser | undefined): Promise<IntegrationConnection> {
    this.requireActor(user);
    const connection = await this.prisma.integrationConnection.findUnique({ where: { id } });
    if (!connection) throw new NotFoundException("Integration connection not found");
    assertBranchAccess(user, connection.branchId);
    return connection;
  }

  /** Every write creates both a durable audit record and a queryable log row. */
  private async log(input: LogInput): Promise<void> {
    await this.prisma.integrationLog.create({
      data: {
        provider: input.provider,
        event: input.event,
        status: input.status,
        message: input.message ?? null,
        actorId: input.actorId ?? null,
        branchId: input.branchId ?? null,
        connectionId: input.connectionId ?? null,
      },
    });
  }

  /** Webhook events have no authenticated branch; only operators can see them. */
  async recordWebhookLog(provider: string, event: string, status: string, message: string): Promise<void> {
    await this.log({ provider, event, status, message });
  }

  async list(user: AuthenticatedUser | undefined, branchId?: string): Promise<IntegrationConnectionRecord[]> {
    const actor = this.requireActor(user);
    const scope = scopedBranchId(actor, branchId);
    const rows = await this.prisma.integrationConnection.findMany({
      where: scope ? { branchId: scope } : {},
      orderBy: { createdAt: "desc" },
    });
    return rows.map((row) => this.toRecord(row));
  }

  async create(input: IntegrationConnectionInput, user: AuthenticatedUser | undefined): Promise<IntegrationConnectionRecord> {
    const actor = this.requireActor(user);
    const branchId = this.requireBranch(actor, input.branchId);
    const connection = await this.prisma.integrationConnection.create({
      data: {
        provider: input.provider,
        displayName: input.displayName,
        enabled: input.enabled,
        endpoint: input.endpoint ?? null,
        // Only the variable name is persisted; the value is never read.
        secretRef: input.secretRef ?? null,
        branchId,
        createdById: actor.id,
      },
    });
    const details = { branchId, provider: connection.provider, displayName: connection.displayName, secretRef: connection.secretRef };
    await this.audit.record("integration.connection.create", `integration:${connection.provider}`, connection.id, details, {
      userId: actor.id,
    });
    await this.log({
      ...details,
      event: "connection.create",
      status: "CREATED",
      message: `Created ${connection.provider} connection`,
      actorId: actor.id,
      branchId,
      connectionId: connection.id,
    });
    return this.toRecord(connection);
  }

  async update(
    id: string,
    input: IntegrationConnectionPatch,
    user: AuthenticatedUser | undefined
  ): Promise<IntegrationConnectionRecord> {
    const actor = this.requireActor(user);
    const existing = await this.findForUser(id, actor);
    if (input.branchId && input.branchId !== existing.branchId) {
      throw new ForbiddenException("A connection cannot be moved to another branch");
    }
    const connection = await this.prisma.integrationConnection.update({
      where: { id },
      data: {
        ...(input.provider !== undefined ? { provider: input.provider } : {}),
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(input.endpoint !== undefined ? { endpoint: input.endpoint ?? null } : {}),
        ...(input.secretRef !== undefined ? { secretRef: input.secretRef ?? null } : {}),
      },
    });
    const details = {
      branchId: connection.branchId,
      provider: connection.provider,
      displayName: connection.displayName,
      secretRef: connection.secretRef,
    };
    await this.audit.record(
      "integration.connection.update",
      `integration:${connection.provider}`,
      connection.id,
      details,
      { userId: actor.id },
      {
        before: { provider: existing.provider, displayName: existing.displayName, enabled: existing.enabled },
        after: { provider: connection.provider, displayName: connection.displayName, enabled: connection.enabled },
      }
    );
    await this.log({
      ...details,
      event: "connection.update",
      status: "UPDATED",
      message: `Updated ${connection.provider} connection`,
      actorId: actor.id,
      branchId: connection.branchId,
      connectionId: connection.id,
    });
    return this.toRecord(connection);
  }

  async remove(id: string, user: AuthenticatedUser | undefined): Promise<{ deleted: boolean }> {
    const actor = this.requireActor(user);
    const existing = await this.findForUser(id, actor);
    await this.prisma.integrationConnection.delete({ where: { id } });
    await this.audit.record(
      "integration.connection.delete",
      `integration:${existing.provider}`,
      id,
      { branchId: existing.branchId, provider: existing.provider, displayName: existing.displayName },
      { userId: actor.id }
    );
    await this.log({
      provider: existing.provider,
      event: "connection.delete",
      status: "DELETED",
      message: `Deleted ${existing.provider} connection`,
      actorId: actor.id,
      branchId: existing.branchId,
    });
    return { deleted: true };
  }

  /**
   * Records an honest metadata-only attempt. This API does not pretend to
   * deliver a payload to a provider: `ATTEMPTED` simply means an operator
   * asked for a sync, and missing environment configuration is a real failure.
   */
  async sync(id: string, user: AuthenticatedUser | undefined): Promise<IntegrationConnectionRecord> {
    const actor = this.requireActor(user);
    const existing = await this.findForUser(id, actor);
    const attemptedAt = new Date();

    let status = "ATTEMPTED";
    let lastError: string | null = null;
    let message = "Sync attempt recorded; no outbound provider delivery is performed by this API";
    if (!existing.enabled) {
      status = "SKIPPED";
      message = "Sync skipped because the connection is disabled";
    } else if (existing.secretRef && !process.env[existing.secretRef]) {
      status = "FAILED";
      lastError = `Secret environment variable ${existing.secretRef} is not configured`;
      message = lastError;
    }

    const connection = await this.prisma.integrationConnection.update({
      where: { id },
      data: { status, lastSyncAt: attemptedAt, lastError },
    });
    await this.audit.record(
      "integration.sync",
      `integration:${connection.provider}`,
      connection.id,
      { branchId: connection.branchId, status, lastError, secretRef: connection.secretRef },
      { userId: actor.id }
    );
    await this.log({
      provider: connection.provider,
      event: "connection.sync",
      status,
      message,
      actorId: actor.id,
      branchId: connection.branchId,
      connectionId: connection.id,
    });
    return this.toRecord(connection);
  }

  async logs(user: AuthenticatedUser | undefined, query: IntegrationLogQuery): Promise<IntegrationLogRecord[]> {
    const actor = this.requireActor(user);
    const branchId = scopedBranchId(actor, query.branchId);
    const rows = await this.prisma.integrationLog.findMany({
      where: {
        ...(branchId ? { branchId } : {}),
        ...(query.provider ? { provider: query.provider } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: query.limit,
    });
    return rows.map((row) => this.toLogRecord(row));
  }
}
