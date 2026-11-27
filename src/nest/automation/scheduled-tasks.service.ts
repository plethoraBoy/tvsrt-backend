import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { ScheduledTask } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import type { AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { PrismaService } from "../prisma/prisma.service";
import type { ScheduledTaskInput, ScheduledTaskPatch } from "./automation.schemas";
import {
  assertRecordBranch,
  iso,
  readBranchFilter,
  requireActor,
  requireWriteBranch,
} from "./automation.util";
import { WorkflowRulesService } from "./workflow-rules.service";
import { WorkflowRunsService } from "./workflow-runs.service";

export interface ScheduledTaskRecord {
  id: string;
  name: string;
  ruleId: string;
  cadence: string;
  nextRunAt: string;
  enabled: boolean;
  lastRunAt: string | null;
  lastStatus: string | null;
}

interface ListQuery {
  branchId?: string;
  enabled?: "true" | "false";
}

@Injectable()
export class ScheduledTasksService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(WorkflowRulesService) private readonly rules: WorkflowRulesService,
    @Inject(WorkflowRunsService) private readonly runs: WorkflowRunsService
  ) {}

  private toRecord(task: ScheduledTask): ScheduledTaskRecord {
    return {
      id: task.id,
      name: task.name,
      ruleId: task.ruleId,
      cadence: task.cadence,
      nextRunAt: task.nextRunAt.toISOString(),
      enabled: task.enabled,
      lastRunAt: iso(task.lastRunAt),
      lastStatus: task.lastStatus,
    };
  }

  private async findForUser(id: string, user: AuthenticatedUser | undefined): Promise<ScheduledTask> {
    requireActor(user);
    const task = await this.prisma.scheduledTask.findUnique({ where: { id } });
    if (!task) throw new NotFoundException("Scheduled task not found");
    assertRecordBranch(user, task.branchId);
    return task;
  }

  async list(user: AuthenticatedUser | undefined, query: ListQuery = {}): Promise<ScheduledTaskRecord[]> {
    const branchId = readBranchFilter(user, query.branchId);
    const tasks = await this.prisma.scheduledTask.findMany({
      where: {
        ...(branchId ? { branchId } : {}),
        ...(query.enabled ? { enabled: query.enabled === "true" } : {}),
      },
      orderBy: { nextRunAt: "asc" },
    });
    return tasks.map((task) => this.toRecord(task));
  }

  async create(input: ScheduledTaskInput, user: AuthenticatedUser | undefined): Promise<ScheduledTaskRecord> {
    const actor = requireActor(user);
    const rule = await this.rules.requireRecord(input.ruleId, actor);
    const branchId = input.branchId ? requireWriteBranch(actor, input.branchId) : rule.branchId;
    if (branchId !== rule.branchId) throw new ForbiddenException("Task branch must match the rule branch");

    const task = await this.prisma.scheduledTask.create({
      data: {
        name: input.name,
        ruleId: input.ruleId,
        cadence: input.cadence,
        nextRunAt: new Date(input.nextRunAt),
        enabled: input.enabled,
        branchId,
        createdById: actor.id,
      },
    });
    await this.audit.record(
      "scheduledTask.create",
      "scheduled-task",
      task.id,
      { branchId, name: task.name, ruleId: task.ruleId, cadence: task.cadence, nextRunAt: task.nextRunAt.toISOString() },
      { userId: actor.id }
    );
    return this.toRecord(task);
  }

  async update(id: string, input: ScheduledTaskPatch, user: AuthenticatedUser | undefined): Promise<ScheduledTaskRecord> {
    const actor = requireActor(user);
    const existing = await this.findForUser(id, actor);
    if (Object.keys(input).length === 0) throw new BadRequestException("No fields to update");

    const ruleId = input.ruleId ?? existing.ruleId;
    const rule = ruleId === existing.ruleId ? undefined : await this.rules.requireRecord(ruleId, actor);
    const branchId = input.branchId ? requireWriteBranch(actor, input.branchId) : existing.branchId;
    const effectiveRuleBranchId = rule?.branchId ?? existing.branchId;
    if (branchId !== effectiveRuleBranchId) throw new ForbiddenException("Task branch must match the rule branch");

    const task = await this.prisma.scheduledTask.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ruleId,
        ...(input.cadence !== undefined ? { cadence: input.cadence } : {}),
        ...(input.nextRunAt !== undefined ? { nextRunAt: new Date(input.nextRunAt) } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      },
    });
    await this.audit.record(
      "scheduledTask.update",
      "scheduled-task",
      id,
      { branchId, name: task.name, ruleId: task.ruleId, cadence: task.cadence },
      { userId: actor.id },
      {
        before: { name: existing.name, ruleId: existing.ruleId, cadence: existing.cadence, enabled: existing.enabled },
        after: { name: task.name, ruleId: task.ruleId, cadence: task.cadence, enabled: task.enabled },
      }
    );
    return this.toRecord(task);
  }

  async remove(id: string, user: AuthenticatedUser | undefined): Promise<{ deleted: boolean }> {
    const actor = requireActor(user);
    const existing = await this.findForUser(id, actor);
    await this.prisma.scheduledTask.delete({ where: { id } });
    await this.audit.record(
      "scheduledTask.delete",
      "scheduled-task",
      id,
      { branchId: existing.branchId, name: existing.name, ruleId: existing.ruleId },
      { userId: actor.id },
      { before: { name: existing.name, cadence: existing.cadence, enabled: existing.enabled } }
    );
    return { deleted: true };
  }

  /** Explicit task run uses the same WorkflowRunsService as the scheduler. */
  async runNow(id: string, user: AuthenticatedUser | undefined) {
    const actor = requireActor(user);
    const task = await this.findForUser(id, actor);
    const run = await this.runs.runRule(task.ruleId, actor, {
      trigger: "SCHEDULED",
      branchId: task.branchId,
      runKey: `task-now:${task.id}:${randomUUID()}`,
    });
    await this.prisma.scheduledTask.update({
      where: { id },
      data: { lastRunAt: new Date(), lastStatus: run.status },
    });
    await this.audit.record(
      "scheduledTask.run",
      "scheduled-task",
      id,
      { branchId: task.branchId, ruleId: task.ruleId, runId: run.id, status: run.status, matched: run.matched },
      { userId: actor.id }
    );
    return run;
  }

  async findForSystem(id: string, branchId: string): Promise<ScheduledTask> {
    const task = await this.prisma.scheduledTask.findUnique({ where: { id } });
    if (!task || task.branchId !== branchId) throw new NotFoundException("Scheduled task not found");
    return task;
  }

  async markSystemRun(taskId: string, status: string, at: Date): Promise<void> {
    await this.prisma.scheduledTask.update({
      where: { id: taskId },
      data: { lastRunAt: at, lastStatus: status },
    });
  }
}
