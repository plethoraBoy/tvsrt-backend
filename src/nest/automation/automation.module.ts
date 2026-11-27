import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AutomationController } from "./automation.controller";
import {
  AUTOMATION_SCHEDULER_OPTIONS,
  AutomationSchedulerService,
  resolveAutomationSchedulerOptions,
} from "./automation-scheduler.service";
import { ApprovalsService } from "./approvals.service";
import { ScheduledTasksService } from "./scheduled-tasks.service";
import { WorkflowEvaluationService } from "./workflow-evaluation.service";
import { WorkflowRulesService } from "./workflow-rules.service";
import { WorkflowRunsService } from "./workflow-runs.service";

@Module({
  imports: [AuditModule],
  controllers: [AutomationController],
  providers: [
    WorkflowRulesService,
    WorkflowEvaluationService,
    WorkflowRunsService,
    ApprovalsService,
    ScheduledTasksService,
    AutomationSchedulerService,
    {
      provide: AUTOMATION_SCHEDULER_OPTIONS,
      useFactory: () => resolveAutomationSchedulerOptions(),
    },
  ],
  exports: [
    WorkflowRulesService,
    WorkflowEvaluationService,
    WorkflowRunsService,
    ApprovalsService,
    ScheduledTasksService,
    AutomationSchedulerService,
  ],
})
export class AutomationModule {}
