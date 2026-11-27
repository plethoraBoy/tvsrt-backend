import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { TASK_CADENCES } from "./automation.schemas";
import { ScheduledTasksService } from "./scheduled-tasks.service";
import { WorkflowRunsService } from "./workflow-runs.service";

export const AUTOMATION_SCHEDULER_OPTIONS = Symbol("AUTOMATION_SCHEDULER_OPTIONS");

export interface AutomationSchedulerOptions {
  enabled: boolean;
  intervalMs: number;
}

export function resolveAutomationSchedulerOptions(env: NodeJS.ProcessEnv = process.env): AutomationSchedulerOptions {
  const flag = (env.AUTOMATION_SCHEDULER_ENABLED ?? "").trim().toLowerCase();
  const parsedInterval = Number(env.AUTOMATION_SCHEDULER_INTERVAL_MS);
  return {
    enabled: flag === "true" || flag === "1" || flag === "yes",
    intervalMs: Number.isFinite(parsedInterval) && parsedInterval >= 1000 ? Math.floor(parsedInterval) : 60_000,
  };
}

type Cadence = (typeof TASK_CADENCES)[number];

const CADENCE_MS: Record<Exclude<Cadence, "MONTHLY">, number> = {
  HOURLY: 60 * 60 * 1000,
  DAILY: 24 * 60 * 60 * 1000,
  WEEKLY: 7 * 24 * 60 * 60 * 1000,
};

/** Returns the next slot strictly after `now`, anchored on the previous slot. */
export function advanceNextRun(cadence: string, previous: Date, now: Date): Date {
  let next: Date;
  if (cadence === "MONTHLY") {
    next = new Date(previous.getTime());
    next.setMonth(next.getMonth() + 1);
  } else {
    const interval = CADENCE_MS[cadence as Exclude<Cadence, "MONTHLY">] ?? CADENCE_MS.DAILY;
    next = new Date(previous.getTime() + interval);
  }
  if (next.getTime() <= now.getTime()) {
    const fallback = CADENCE_MS[cadence as Exclude<Cadence, "MONTHLY">] ?? CADENCE_MS.DAILY;
    next = new Date(now.getTime() + fallback);
  }
  return next;
}

/**
 * Lightweight in-process due-task executor. It is opt-in
 * (AUTOMATION_SCHEDULER_ENABLED) and only safe as a single backend instance:
 * multiple replicas would each wake for the same due task. The conditional
 * `nextRunAt` claim plus the unique `WorkflowRun.runKey` make each task slot
 * idempotent even if two processes race, but leader election / a durable queue
 * is intentionally out of scope for this implementation.
 */
@Injectable()
export class AutomationSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AutomationSchedulerService.name);
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduledTasksService) private readonly tasks: ScheduledTasksService,
    @Inject(WorkflowRunsService) private readonly runs: WorkflowRunsService,
    @Inject(AUTOMATION_SCHEDULER_OPTIONS) private readonly options: AutomationSchedulerOptions
  ) {}

  onModuleInit(): void {
    if (!this.options.enabled) return;
    this.timer = setInterval(() => {
      void this.runDueTasks().catch((error) => {
        this.logger.warn(`Scheduled automation tick failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    }, this.options.intervalMs);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Executes all due tasks whose slot can be claimed by this process. */
  async runDueTasks(now: Date = new Date()): Promise<number> {
    const due = await this.prisma.scheduledTask.findMany({
      where: { enabled: true, nextRunAt: { lte: now } },
      orderBy: { nextRunAt: "asc" },
      take: 50,
    });

    let executed = 0;
    for (const task of due) {
      const slot = task.nextRunAt.toISOString();
      // Atomic claim: only the update that still sees this exact due slot wins.
      const claim = await this.prisma.scheduledTask.updateMany({
        where: { id: task.id, enabled: true, nextRunAt: task.nextRunAt },
        data: {
          nextRunAt: advanceNextRun(task.cadence, task.nextRunAt, now),
          lastRunAt: now,
          lastStatus: "RUNNING",
        },
      });
      if (claim.count === 0) continue;

      const rule = await this.prisma.workflowRule.findUnique({ where: { id: task.ruleId } });
      if (!rule || !rule.enabled || rule.branchId !== task.branchId) {
        await this.tasks.markSystemRun(task.id, "SKIPPED", now);
        continue;
      }

      try {
        const run = await this.runs.runRule(task.ruleId, undefined, {
          trigger: "SCHEDULED",
          branchId: task.branchId,
          runKey: `scheduled:${task.id}:${slot}`,
        });
        await this.tasks.markSystemRun(task.id, run.status, now);
        executed += 1;
      } catch {
        // WorkflowRunsService already audits failures; the task still advances
        // so one bad rule cannot block the rest of the schedule.
        await this.tasks.markSystemRun(task.id, "FAILED", now);
      }
    }
    return executed;
  }
}
