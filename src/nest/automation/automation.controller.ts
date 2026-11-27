import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser, type AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { Permissions } from "../common/decorators/permissions.decorator";
import { parseBody } from "../common/input-validation";
import { PERMISSIONS } from "../common/permissions";
import { ApprovalsService } from "./approvals.service";
import {
  APPROVAL_DECIDE_PERMISSION,
  approvalCreateSchema,
  approvalDecisionSchema,
  approvalListQuerySchema,
  ruleListQuerySchema,
  runListQuerySchema,
  scheduledTaskCreateSchema,
  scheduledTaskUpdateSchema,
  taskListQuerySchema,
  workflowRuleCreateSchema,
  workflowRuleUpdateSchema,
} from "./automation.schemas";
import { ScheduledTasksService } from "./scheduled-tasks.service";
import { WorkflowRulesService } from "./workflow-rules.service";
import { WorkflowRunsService } from "./workflow-runs.service";

@ApiTags("automation")
@ApiBearerAuth()
@Controller("automation")
export class AutomationController {
  constructor(
    @Inject(WorkflowRulesService) private readonly rules: WorkflowRulesService,
    @Inject(WorkflowRunsService) private readonly runs: WorkflowRunsService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(ScheduledTasksService) private readonly tasks: ScheduledTasksService
  ) {}

  @Get("rules")
  @Permissions(PERMISSIONS.settings.view)
  listRules(@Query() query: unknown, @CurrentUser() user?: AuthenticatedUser) {
    return this.rules.list(user, parseBody(ruleListQuerySchema, query));
  }

  @Post("rules")
  @Permissions(PERMISSIONS.settings.manage)
  createRule(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    return this.rules.create(parseBody(workflowRuleCreateSchema, body), user);
  }

  @Get("rules/:id")
  @Permissions(PERMISSIONS.settings.view)
  getRule(@Param("id") id: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.rules.get(id, user);
  }

  @Put("rules/:id")
  @Permissions(PERMISSIONS.settings.manage)
  updateRule(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    return this.rules.update(id, parseBody(workflowRuleUpdateSchema, body), user);
  }

  @Delete("rules/:id")
  @Permissions(PERMISSIONS.settings.manage)
  removeRule(@Param("id") id: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.rules.remove(id, user);
  }

  @Post("rules/:id/run")
  @Permissions(PERMISSIONS.settings.manage)
  runRule(@Param("id") id: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.runs.runRule(id, user);
  }

  @Get("runs")
  @Permissions(PERMISSIONS.settings.view)
  listRuns(@Query() query: unknown, @CurrentUser() user?: AuthenticatedUser) {
    return this.runs.list(user, parseBody(runListQuerySchema, query));
  }

  @Post("runs/:id/retry")
  @Permissions(PERMISSIONS.settings.manage)
  retryRun(@Param("id") id: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.runs.retry(id, user);
  }

  @Get("approvals")
  @Permissions(PERMISSIONS.settings.view)
  listApprovals(@Query() query: unknown, @CurrentUser() user?: AuthenticatedUser) {
    return this.approvals.list(user, parseBody(approvalListQuerySchema, query));
  }

  @Post("approvals")
  @Permissions(PERMISSIONS.settings.manage)
  createApproval(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    return this.approvals.create(parseBody(approvalCreateSchema, body), user);
  }

  @Post("approvals/:id/decide")
  @Permissions(APPROVAL_DECIDE_PERMISSION)
  decideApproval(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    return this.approvals.decide(id, parseBody(approvalDecisionSchema, body), user);
  }

  @Get("scheduled-tasks")
  @Permissions(PERMISSIONS.settings.view)
  listTasks(@Query() query: unknown, @CurrentUser() user?: AuthenticatedUser) {
    return this.tasks.list(user, parseBody(taskListQuerySchema, query));
  }

  @Post("scheduled-tasks")
  @Permissions(PERMISSIONS.settings.manage)
  createTask(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    return this.tasks.create(parseBody(scheduledTaskCreateSchema, body), user);
  }

  @Put("scheduled-tasks/:id")
  @Permissions(PERMISSIONS.settings.manage)
  updateTask(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    return this.tasks.update(id, parseBody(scheduledTaskUpdateSchema, body), user);
  }

  @Delete("scheduled-tasks/:id")
  @Permissions(PERMISSIONS.settings.manage)
  removeTask(@Param("id") id: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.tasks.remove(id, user);
  }

  @Post("scheduled-tasks/:id/run")
  @Permissions(PERMISSIONS.settings.manage)
  runTask(@Param("id") id: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.tasks.runNow(id, user);
  }
}
