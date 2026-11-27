import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { WorkflowRule } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import type { AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { PrismaService } from "../prisma/prisma.service";
import type { WorkflowRuleInput, WorkflowRulePatch } from "./automation.schemas";
import {
  assertRecordBranch,
  parsedArray,
  parsedObject,
  readBranchFilter,
  requireActor,
  requireWriteBranch,
} from "./automation.util";

export interface WorkflowRuleRecord {
  id: string;
  name: string;
  description: string | null;
  trigger: string;
  conditions: Record<string, unknown>;
  actions: unknown[];
  enabled: boolean;
  branchId: string;
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ListQuery {
  branchId?: string;
  enabled?: "true" | "false";
  trigger?: string;
}

@Injectable()
export class WorkflowRulesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService
  ) {}

  private toRecord(rule: WorkflowRule): WorkflowRuleRecord {
    return {
      id: rule.id,
      name: rule.name,
      description: rule.description,
      trigger: rule.trigger,
      conditions: parsedObject(rule.conditions),
      actions: parsedArray(rule.actions),
      enabled: rule.enabled,
      branchId: rule.branchId,
      createdById: rule.createdById,
      createdAt: rule.createdAt.toISOString(),
      updatedAt: rule.updatedAt.toISOString(),
    };
  }

  private async findForUser(id: string, user: AuthenticatedUser | undefined): Promise<WorkflowRule> {
    requireActor(user);
    const rule = await this.prisma.workflowRule.findUnique({ where: { id } });
    if (!rule) throw new NotFoundException("Workflow rule not found");
    assertRecordBranch(user, rule.branchId);
    return rule;
  }

  async list(user: AuthenticatedUser | undefined, query: ListQuery = {}): Promise<WorkflowRuleRecord[]> {
    const branchId = readBranchFilter(user, query.branchId);
    const rules = await this.prisma.workflowRule.findMany({
      where: {
        ...(branchId ? { branchId } : {}),
        ...(query.enabled ? { enabled: query.enabled === "true" } : {}),
        ...(query.trigger ? { trigger: query.trigger } : {}),
      },
      orderBy: { createdAt: "desc" },
    });
    return rules.map((rule) => this.toRecord(rule));
  }

  async get(id: string, user: AuthenticatedUser | undefined): Promise<WorkflowRuleRecord> {
    return this.toRecord(await this.findForUser(id, user));
  }

  async create(input: WorkflowRuleInput, user: AuthenticatedUser | undefined): Promise<WorkflowRuleRecord> {
    const actor = requireActor(user);
    const branchId = requireWriteBranch(actor, input.branchId);
    const rule = await this.prisma.workflowRule.create({
      data: {
        name: input.name,
        description: input.description ?? null,
        trigger: input.trigger,
        conditions: JSON.stringify(input.conditions),
        actions: JSON.stringify(input.actions),
        enabled: input.enabled,
        branchId,
        createdById: actor.id,
        updatedById: actor.id,
      },
    });
    await this.audit.record(
      "workflow.rule.create",
      "workflow-rule",
      rule.id,
      { branchId, name: rule.name, trigger: rule.trigger, actions: parsedArray(rule.actions) },
      { userId: actor.id }
    );
    return this.toRecord(rule);
  }

  async update(id: string, input: WorkflowRulePatch, user: AuthenticatedUser | undefined): Promise<WorkflowRuleRecord> {
    const actor = requireActor(user);
    const existing = await this.findForUser(id, actor);
    if (Object.keys(input).length === 0) throw new ConflictException("No fields to update");
    const branchId = input.branchId ? requireWriteBranch(actor, input.branchId) : existing.branchId;
    if (branchId !== existing.branchId) {
      throw new ConflictException("A workflow rule cannot be moved to another branch");
    }
    const rule = await this.prisma.workflowRule.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description ?? null } : {}),
        ...(input.trigger !== undefined ? { trigger: input.trigger } : {}),
        ...(input.conditions !== undefined ? { conditions: JSON.stringify(input.conditions) } : {}),
        ...(input.actions !== undefined ? { actions: JSON.stringify(input.actions) } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        updatedById: actor.id,
      },
    });
    await this.audit.record(
      "workflow.rule.update",
      "workflow-rule",
      rule.id,
      { branchId, name: rule.name, trigger: rule.trigger },
      { userId: actor.id },
      {
        before: {
          name: existing.name,
          trigger: existing.trigger,
          enabled: existing.enabled,
          conditions: parsedObject(existing.conditions),
          actions: parsedArray(existing.actions),
        },
        after: {
          name: rule.name,
          trigger: rule.trigger,
          enabled: rule.enabled,
          conditions: parsedObject(rule.conditions),
          actions: parsedArray(rule.actions),
        },
      }
    );
    return this.toRecord(rule);
  }

  async remove(id: string, user: AuthenticatedUser | undefined): Promise<{ deleted: boolean }> {
    const actor = requireActor(user);
    const existing = await this.findForUser(id, actor);
    await this.prisma.workflowRule.delete({ where: { id } });
    await this.audit.record(
      "workflow.rule.delete",
      "workflow-rule",
      id,
      { branchId: existing.branchId, name: existing.name, trigger: existing.trigger },
      { userId: actor.id },
      { before: { name: existing.name, trigger: existing.trigger, enabled: existing.enabled } }
    );
    return { deleted: true };
  }

  /** Used by other automation services; returns the scoped Prisma row. */
  async requireRecord(id: string, user: AuthenticatedUser | undefined): Promise<WorkflowRule> {
    return this.findForUser(id, user);
  }

  /** Used by the scheduler, which has no HTTP actor. */
  async requireSystemRecord(id: string, branchId: string): Promise<WorkflowRule> {
    const rule = await this.prisma.workflowRule.findUnique({ where: { id } });
    if (!rule) throw new NotFoundException("Workflow rule not found");
    if (rule.branchId !== branchId) throw new NotFoundException("Workflow rule not found");
    if (!rule.enabled) throw new ConflictException("Workflow rule is disabled");
    return rule;
  }
}
