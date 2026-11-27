import { ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { assertBranchAccess, scopedBranchId } from "../common/branch-scope";
import { resolveEffectivePermissions } from "../common/effective-permissions";
import { ADMIN_ROLES, hasPermission, isSuperAdminRole } from "../common/permissions";
import { assertEnterprisePermission } from "./enterprise-authorization";
import { requireDescriptor, type EnterpriseContext } from "./enterprise.context";
import {
  ENTERPRISE_DESCRIPTORS,
  type EnterpriseDescriptor,
} from "./enterprise.registry";
import type { EnterpriseListQuery } from "./enterprise.schemas";
import { applyWorkflowSideEffects } from "./enterprise-workflows";

type EntityInput = Record<string, unknown>;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function json(value: Record<string, unknown>): Prisma.InputJsonValue {
  return value as unknown as Prisma.InputJsonValue;
}

/** Synthetic descriptor used only to give metadata reads the standard audit shape. */
const DESCRIPTOR_AUDIT_ENTITY: EnterpriseDescriptor = {
  key: "descriptors",
  label: "Enterprise Descriptors",
  section: "enterprise",
  surface: "resource",
  route: "/enterprise/descriptors",
  permission: "",
  fields: [],
  columns: [],
};

@Injectable()
export class EnterpriseService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService
  ) {}

  /** Metadata for the web workspace; `permitted` is computed from live grants. */
  async describeAll(context: EnterpriseContext | undefined) {
    if (!context?.user) throw new ForbiddenException("Unauthorized");
    const roleName = context.user.role?.name ?? "";
    const grants = await resolveEffectivePermissions(
      this.prisma,
      context.user.roleId,
      roleName,
      context.user.id,
      context.user.branchId,
    );
    const superAdmin = isSuperAdminRole(roleName);
    const descriptors = ENTERPRISE_DESCRIPTORS.map((descriptor) => ({
      ...descriptor,
      permitted:
        descriptor.permission === "" ||
        (descriptor.permission === "superadmin" ? superAdmin : hasPermission(grants, descriptor.permission)),
    }));
    await this.auditRead(context, DESCRIPTOR_AUDIT_ENTITY, "enterprise.descriptors.view", null, scopedBranchId(context.user) ?? null);
    return descriptors;
  }

  async describe(key: string, context?: EnterpriseContext) {
    const descriptor = requireDescriptor(key);
    if (context) {
      await this.auditRead(context, descriptor, "enterprise.descriptor.view", key, scopedBranchId(context.user) ?? null);
    }
    return descriptor;
  }

  async list(context: EnterpriseContext, key: string, query: EnterpriseListQuery) {
    const descriptor = requireDescriptor(key, "resource");
    await assertEnterprisePermission(this.prisma, context, descriptor);
    const branchId = scopedBranchId(context.user, query.branchId) ?? undefined;
    const recycleBin = descriptor.workflow === "recycleBin";
    const where: Prisma.EnterpriseRecordWhereInput = {
      // The recycle bin is a cross-resource view of archived records; every
      // other resource is isolated to its own descriptor key.
      ...(recycleBin ? {} : { key }),
      deletedAt: recycleBin ? { not: null } : null,
      ...(branchId ? { branchId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search } },
              { id: { contains: query.search } },
              { status: { contains: query.search } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.enterpriseRecord.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.enterpriseRecord.count({ where }),
    ]);
    await this.auditRead(context, descriptor, `enterprise.${key}.list`, null, branchId ?? null, { items: items.length, total });
    return { items, total, page: query.page, pageSize: query.pageSize, descriptor };
  }

  async get(context: EnterpriseContext, key: string, id: string) {
    const descriptor = requireDescriptor(key, "resource");
    await assertEnterprisePermission(this.prisma, context, descriptor);
    const record = await this.findRecord(key, id, descriptor.workflow === "recycleBin");
    if (!record) throw new NotFoundException("Enterprise record not found");
    assertBranchAccess(context.user, record.branchId);
    await this.auditRead(context, descriptor, `enterprise.${key}.view`, record.id, record.branchId);
    return record;
  }

  async create(context: EnterpriseContext, key: string, input: EntityInput) {
    const descriptor = requireDescriptor(key, "resource");
    await assertEnterprisePermission(this.prisma, context, descriptor);
    this.assertAuthenticated(context);
    const branchId = this.writeBranch(context, input.branchId);
    this.assertWorkflowBranches(context, descriptor, input);

    const { payload, fieldData } = this.splitInput(descriptor, input);
    const action = `enterprise.${key}.create`;
    const result = await this.prisma.$transaction(async (tx) => {
      const created = await tx.enterpriseRecord.create({
        data: {
          key,
          name: String(input.name),
          branchId,
          status: String(input.status ?? "ACTIVE"),
          payload: json(payload),
          createdById: context.user.id,
          updatedById: context.user.id,
        },
      });
      const effect = await applyWorkflowSideEffects(tx, {
        descriptor,
        data: fieldData,
        record: created,
        actorId: context.user.id,
      });
      const finalPayload = effect.marker ? { ...payload, __sideEffects: effect.marker } : payload;
      const record = effect.marker
        ? await tx.enterpriseRecord.update({ where: { id: created.id }, data: { payload: json(finalPayload) } })
        : created;
      return { record, sideEffects: effect.sideEffects };
    });

    await this.audit.record(
      action,
      key,
      result.record.id,
      this.auditDetails(context, descriptor, result.record.id, action, branchId, { sideEffects: result.sideEffects }),
      { userId: context.user.id, ip: context.ip, userAgent: context.device },
      { before: null, after: { ...result.record, sideEffects: result.sideEffects } }
    );
    return { ...result.record, sideEffects: result.sideEffects };
  }

  async update(context: EnterpriseContext, key: string, id: string, input: EntityInput) {
    const descriptor = requireDescriptor(key, "resource");
    await assertEnterprisePermission(this.prisma, context, descriptor);
    this.assertAuthenticated(context);
    const before = await this.findRecord(key, id, false);
    if (!before) throw new NotFoundException("Enterprise record not found");
    assertBranchAccess(context.user, before.branchId);

    const branchId = this.writeBranch(context, input.branchId ?? before.branchId);
    this.assertWorkflowBranches(context, descriptor, input);
    const { payload, fieldData } = this.splitInput(descriptor, input, asRecord(before.payload));
    const action = `enterprise.${key}.update`;
    const result = await this.prisma.$transaction(async (tx) => {
      const effect = await applyWorkflowSideEffects(tx, {
        descriptor,
        data: fieldData,
        record: before,
        previousPayload: before.payload,
        actorId: context.user.id,
      });
      const finalPayload = effect.marker ? { ...payload, __sideEffects: effect.marker } : payload;
      const record = await tx.enterpriseRecord.update({
        where: { id: before.id },
        data: {
          name: input.name === undefined ? before.name : String(input.name),
          status: input.status === undefined ? before.status : String(input.status),
          branchId,
          payload: json(finalPayload),
          updatedById: context.user.id,
        },
      });
      return { record, sideEffects: effect.sideEffects };
    });
    await this.audit.record(
      action,
      key,
      before.id,
      this.auditDetails(context, descriptor, before.id, action, branchId, { sideEffects: result.sideEffects }),
      { userId: context.user.id, ip: context.ip, userAgent: context.device },
      { before, after: { ...result.record, sideEffects: result.sideEffects } }
    );
    return { ...result.record, sideEffects: result.sideEffects };
  }

  async archive(context: EnterpriseContext, key: string, id: string, reason?: string | null) {
    const descriptor = requireDescriptor(key, "resource");
    await assertEnterprisePermission(this.prisma, context, descriptor);
    this.assertAuthenticated(context);
    const before = await this.findRecord(key, id, false);
    if (!before) throw new NotFoundException("Enterprise record not found");
    assertBranchAccess(context.user, before.branchId);
    const after = await this.prisma.enterpriseRecord.update({
      where: { id: before.id },
      data: { deletedAt: new Date(), updatedById: context.user.id },
    });
    const action = `enterprise.${key}.delete`;
    await this.audit.record(
      action,
      key,
      before.id,
      this.auditDetails(context, descriptor, before.id, action, before.branchId, { reason: reason ?? context.reason }),
      { userId: context.user.id, ip: context.ip, userAgent: context.device },
      { before, after }
    );
    return { ...after, sideEffects: "NONE" };
  }

  async restore(context: EnterpriseContext, key: string, id: string, reason?: string | null) {
    const descriptor = requireDescriptor(key, "resource");
    await assertEnterprisePermission(this.prisma, context, descriptor);
    this.assertAuthenticated(context);
    const before = await this.prisma.enterpriseRecord.findFirst({ where: { id, key, deletedAt: { not: null } } });
    if (!before) throw new NotFoundException("Archived enterprise record not found");
    assertBranchAccess(context.user, before.branchId);
    const after = await this.prisma.enterpriseRecord.update({
      where: { id: before.id },
      data: { deletedAt: null, updatedById: context.user.id },
    });
    const action = `enterprise.${key}.restore`;
    await this.audit.record(
      action,
      key,
      before.id,
      this.auditDetails(context, descriptor, before.id, action, before.branchId, { reason: reason ?? context.reason }),
      { userId: context.user.id, ip: context.ip, userAgent: context.device },
      { before, after }
    );
    return { ...after, sideEffects: "NONE" };
  }

  private assertAuthenticated(context: EnterpriseContext): void {
    if (!context?.user) throw new ForbiddenException("Unauthorized");
  }

  private allowsCrossBranch(user: EnterpriseContext["user"]): boolean {
    const role = user.role?.name ?? "";
    return ADMIN_ROLES.has(role) || ADMIN_ROLES.has(role.toUpperCase());
  }

  private writeBranch(context: EnterpriseContext, requested?: unknown): string | null {
    const value = typeof requested === "string" && requested.trim() ? requested.trim() : undefined;
    if (!this.allowsCrossBranch(context.user)) {
      if (value && value !== context.user.branchId) {
        throw new ForbiddenException("Cross-branch access is forbidden");
      }
      return context.user.branchId ?? null;
    }
    return value ?? null;
  }

  private assertWorkflowBranches(context: EnterpriseContext, descriptor: EnterpriseDescriptor, input: EntityInput): void {
    if (this.allowsCrossBranch(context.user)) return;
    for (const field of ["fromBranchId", "toBranchId"]) {
      const value = input[field];
      if (typeof value === "string" && value.trim() && value.trim() !== context.user.branchId) {
        throw new ForbiddenException("Cross-branch access is forbidden");
      }
    }
  }

  private async findRecord(key: string, id: string, archived: boolean) {
    return this.prisma.enterpriseRecord.findFirst({
      where: { id, key, deletedAt: archived ? { not: null } : null },
    });
  }

  private splitInput(descriptor: EnterpriseDescriptor, input: EntityInput, base: Record<string, unknown> = {}) {
    // `reason` is audit metadata but workflow handlers also receive it so
    // inventory ledger rows carry the caller's explanation.
    const reserved = new Set(["name", "status", "branchId", "payload"]);
    const fieldData: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(input)) {
      if (!reserved.has(field) && value !== undefined) fieldData[field] = value;
    }
    const payloadBase = descriptor.workflow ? { ...base, ...asRecord(input.payload) } : asRecord(input.payload);
    return {
      payload: descriptor.workflow
        ? { ...payloadBase, ...fieldData, __workflow: descriptor.workflow }
        : payloadBase,
      fieldData,
    };
  }

  /** Audit a non-mutating enterprise endpoint with the standard detail shape. */
  private async auditRead(
    context: EnterpriseContext,
    descriptor: EnterpriseDescriptor,
    action: string,
    entityId: string | null,
    branchId: string | null,
    extra: Record<string, unknown> = {}
  ): Promise<void> {
    await this.audit.record(
      action,
      descriptor.key,
      entityId,
      this.auditDetails(context, descriptor, entityId, action, branchId, extra),
      { userId: context.user.id, ip: context.ip, userAgent: context.device },
      { before: null, after: null }
    );
  }

  private auditDetails(
    context: EnterpriseContext,
    descriptor: EnterpriseDescriptor,
    entityId: string | null,
    action: string,
    branchId: string | null,
    extra: Record<string, unknown> = {}
  ) {
    const details: Record<string, unknown> = {
      module: "enterprise",
      page: descriptor.section,
      entity: descriptor.key,
      entityId,
      action,
      branchId,
      reason: context.reason,
      requestId: context.requestId,
      device: context.device,
      timestamp: new Date().toISOString(),
      ...extra,
    };
    if (extra.reason !== undefined) details.reason = extra.reason;
    return details;
  }
}
