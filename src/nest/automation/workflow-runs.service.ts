import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import type { WorkflowRun } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import type { AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { PrismaService } from "../prisma/prisma.service";
import { WORKFLOW_ACTIONS, WORKFLOW_RUN_STATUSES } from "./automation.schemas";
import {
  assertRecordBranch,
  assertSystemBranch,
  isUniqueViolation,
  parsedArray,
  readBranchFilter,
  requireActor,
} from "./automation.util";
import { WorkflowEvaluationService, type EvaluationResult } from "./workflow-evaluation.service";

export type WorkflowRunTrigger = "MANUAL" | "SCHEDULED" | "RETRY";
export type WorkflowRunStatus = (typeof WORKFLOW_RUN_STATUSES)[number];

export interface RunListQuery {
  branchId?: string;
  status?: WorkflowRunStatus;
}

export interface RunOptions {
  trigger?: WorkflowRunTrigger;
  /** Stable key for scheduler/retry deduplication. Manual runs get a fresh key. */
  runKey?: string;
  /** Branch asserted by a system caller (scheduler), never by an HTTP client. */
  branchId?: string;
  retryOfRunId?: string;
}

export interface WorkflowRunRecord {
  id: string;
  ruleId: string;
  status: string;
  matched: number;
  details: unknown[];
  error: string | null;
  actorId: string | null;
  createdAt: string;
  finishedAt: string | null;
}

@Injectable()
export class WorkflowRunsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(WorkflowEvaluationService) private readonly evaluation: WorkflowEvaluationService
  ) {}

  private toRecord(run: WorkflowRun): WorkflowRunRecord {
    return {
      id: run.id,
      ruleId: run.ruleId,
      status: run.status,
      matched: run.matched,
      details: parsedArray(run.details),
      error: run.error,
      actorId: run.actorId,
      createdAt: run.createdAt.toISOString(),
      finishedAt: run.finishedAt ? run.finishedAt.toISOString() : null,
    };
  }

  /** Branch-scoped execution history for manual, scheduled and retry attempts. */
  async list(user: AuthenticatedUser | undefined, query: RunListQuery = {}): Promise<WorkflowRunRecord[]> {
    const branchId = readBranchFilter(user, query.branchId);
    const rows = await this.prisma.workflowRun.findMany({
      where: {
        ...(branchId ? { branchId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      orderBy: { createdAt: "desc" },
    });
    return rows.map((row) => this.toRecord(row));
  }

  /**
   * Single execution path for manual, scheduled and retry runs. Every run is
   * persisted before evaluation and audited after it, including failures.
   */
  async runRule(ruleId: string, user: AuthenticatedUser | undefined, options: RunOptions = {}): Promise<WorkflowRunRecord> {
    const trigger = options.trigger ?? "MANUAL";
    const actor = user ? requireActor(user) : undefined;
    if (!actor && !options.branchId) throw new UnauthorizedException("A system run requires a branch");

    const rule = await this.prisma.workflowRule.findUnique({ where: { id: ruleId } });
    if (!rule) throw new NotFoundException("Workflow rule not found");
    if (actor) assertRecordBranch(actor, rule.branchId);
    else assertSystemBranch(options.branchId as string, rule.branchId);
    if (options.branchId && options.branchId !== rule.branchId) {
      throw new ForbiddenException("Cross-branch access is forbidden");
    }
    if (!rule.enabled) throw new ConflictException("Workflow rule is disabled");

    let run: WorkflowRun;
    try {
      run = await this.prisma.workflowRun.create({
        data: {
          ruleId: rule.id,
          branchId: rule.branchId,
          status: "RUNNING",
          actorId: actor?.id ?? null,
          triggeredBy: trigger,
          runKey: options.runKey ?? null,
          retryOfRunId: options.retryOfRunId ?? null,
        },
      });
    } catch (error) {
      // Idempotent scheduler/retry replay: return the original attempt instead
      // of creating a second run for the same task slot.
      if (isUniqueViolation(error) && options.runKey) {
        const existing = await this.prisma.workflowRun.findUnique({ where: { runKey: options.runKey } });
        if (existing) return this.toRecord(existing);
      }
      throw error;
    }

    let evaluation: EvaluationResult | undefined;
    let errorMessage: string | undefined;
    try {
      evaluation = await this.evaluation.evaluate(rule);
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "Workflow evaluation failed";
    }

    const retriedRunIds: string[] = [];
    const actionErrors: string[] = [];
    const actions = parsedArray(rule.actions).filter(
      (action): action is (typeof WORKFLOW_ACTIONS)[number] =>
        typeof action === "string" && (WORKFLOW_ACTIONS as readonly string[]).includes(action)
    );

    if (evaluation && actions.includes("RETRY_FAILED_JOB")) {
      const failedRuns = await this.prisma.workflowRun.findMany({
        where: {
          ruleId: rule.id,
          branchId: rule.branchId,
          status: "FAILED",
          retryOfRunId: null,
          id: { not: run.id },
        },
        orderBy: { createdAt: "asc" },
        take: 10,
      });
      for (const failed of failedRuns) {
        try {
          const retry = await this.runRule(failed.ruleId, undefined, {
            trigger: "RETRY",
            branchId: rule.branchId,
            runKey: `retry:${failed.id}`,
            retryOfRunId: failed.id,
          });
          retriedRunIds.push(retry.id);
        } catch (error) {
          actionErrors.push(`retry:${failed.id}: ${error instanceof Error ? error.message : "failed"}`);
        }
      }
    }

    const error = [errorMessage, ...actionErrors].filter(Boolean).join("; ") || null;
    const finished = await this.prisma.workflowRun.update({
      where: { id: run.id },
      data: {
        status: error ? "FAILED" : "SUCCESS",
        matched: evaluation?.matched ?? 0,
        details: JSON.stringify(evaluation?.details ?? []),
        error,
        finishedAt: new Date(),
      },
    });

    await this.audit.record(
      "workflow.run",
      "workflow-rule",
      rule.id,
      {
        runId: run.id,
        branchId: rule.branchId,
        trigger,
        matched: finished.matched,
        actions,
        retriedRunIds,
        error,
      },
      { userId: actor?.id ?? null }
    );

    return this.toRecord(finished);
  }

  /**
   * Retry one failed attempt through the same execution path as manual and
   * scheduled runs. The run key makes repeated clicks idempotent.
   */
  async retry(id: string, user: AuthenticatedUser | undefined): Promise<WorkflowRunRecord> {
    const actor = requireActor(user);
    const failed = await this.prisma.workflowRun.findUnique({ where: { id } });
    if (!failed) throw new NotFoundException("Workflow run not found");
    assertRecordBranch(actor, failed.branchId);
    if (failed.status !== "FAILED") throw new ConflictException("Only failed workflow runs can be retried");

    let retry: WorkflowRunRecord;
    try {
      retry = await this.runRule(failed.ruleId, actor, {
        trigger: "RETRY",
        runKey: `retry:${failed.id}`,
        retryOfRunId: failed.id,
        branchId: failed.branchId,
      });
    } catch (error) {
      await this.audit.record(
        "workflow.retry",
        "workflow-run",
        failed.id,
        {
          branchId: failed.branchId,
          ruleId: failed.ruleId,
          status: "FAILED",
          error: error instanceof Error ? error.message : "Retry failed",
        },
        { userId: actor.id }
      );
      throw error;
    }

    await this.audit.record(
      "workflow.retry",
      "workflow-run",
      failed.id,
      {
        branchId: failed.branchId,
        ruleId: failed.ruleId,
        retryRunId: retry.id,
        status: retry.status,
      },
      { userId: actor.id }
    );
    return retry;
  }

  /** Used by the scheduled-task endpoint to report the most recent attempt. */
  async findRun(id: string, user: AuthenticatedUser | undefined): Promise<WorkflowRunRecord> {
    requireActor(user);
    const run = await this.prisma.workflowRun.findUnique({ where: { id } });
    if (!run) throw new NotFoundException("Workflow run not found");
    assertRecordBranch(user, run.branchId);
    return this.toRecord(run);
  }
}
