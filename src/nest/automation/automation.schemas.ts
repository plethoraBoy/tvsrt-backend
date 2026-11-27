import { z } from "zod";
import { PERMISSIONS } from "../common/permissions";

/** Approval decisions use the backend permission registry key. */
export const APPROVAL_DECIDE_PERMISSION = PERMISSIONS.approvals.manage;

export const WORKFLOW_TRIGGERS = [
  "LOW_STOCK",
  "EXPIRY_SOON",
  "KITCHEN_DELAY",
  "DRAFT_SYNC",
] as const;

/** Only safe, server-side actions are accepted from clients. */
export const WORKFLOW_ACTIONS = ["AUDIT_EVENT", "RETRY_FAILED_JOB"] as const;

export const TASK_CADENCES = ["HOURLY", "DAILY", "WEEKLY", "MONTHLY"] as const;

/** Persisted workflow-run statuses exposed to the execution-history panel. */
export const WORKFLOW_RUN_STATUSES = ["RUNNING", "SUCCESS", "FAILED"] as const;

const identifier = z.string().trim().min(1).max(128);
const isoDate = z.string().datetime();
const optionalText = z.string().trim().max(500).nullish();

/**
 * Evaluation filters. Unknown keys are stripped by Zod's default object mode
 * so an old client cannot smuggle Prisma operators into persisted conditions.
 */
export const ruleConditionsSchema = z.object({
  threshold: z.number().finite().nonnegative().optional(),
  days: z.number().int().positive().max(365).optional(),
  minutes: z.number().int().positive().max(10080).optional(),
  hours: z.number().int().positive().max(8760).optional(),
  ingredientId: identifier.optional(),
  status: z.string().trim().min(1).max(64).optional(),
});

export const workflowRuleCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: optionalText,
  trigger: z.enum(WORKFLOW_TRIGGERS),
  conditions: ruleConditionsSchema.default({}),
  actions: z.array(z.enum(WORKFLOW_ACTIONS)).max(WORKFLOW_ACTIONS.length).default(["AUDIT_EVENT"]),
  enabled: z.boolean().default(true),
  // Admin-only targeting; ignored for branch-bound users in the service.
  branchId: identifier.optional(),
});

export const workflowRuleUpdateSchema = workflowRuleCreateSchema.partial();

export const approvalCreateSchema = z.object({
  subject: z.string().trim().min(1).max(160),
  description: optionalText,
  approverId: identifier.optional(),
  ruleId: identifier.optional(),
  branchId: identifier.optional(),
});

export const approvalDecisionSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  comment: z.string().trim().max(1000).optional(),
});

export const scheduledTaskCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  ruleId: identifier,
  // The contract does not freeze cadence values; the in-process scheduler
  // understands the known ones and safely falls back to DAILY for others.
  cadence: z.string().trim().min(1).max(64),
  nextRunAt: isoDate,
  enabled: z.boolean().default(true),
  branchId: identifier.optional(),
});

export const scheduledTaskUpdateSchema = scheduledTaskCreateSchema.partial();

export const ruleListQuerySchema = z.object({
  branchId: identifier.optional(),
  enabled: z.enum(["true", "false"]).optional(),
  trigger: z.enum(WORKFLOW_TRIGGERS).optional(),
});

export const approvalListQuerySchema = z.object({
  branchId: identifier.optional(),
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
});

export const taskListQuerySchema = z.object({
  branchId: identifier.optional(),
  enabled: z.enum(["true", "false"]).optional(),
});

export const runListQuerySchema = z.object({
  branchId: identifier.optional(),
  status: z.enum(WORKFLOW_RUN_STATUSES).optional(),
});

export type WorkflowRuleInput = z.infer<typeof workflowRuleCreateSchema>;
export type WorkflowRulePatch = z.infer<typeof workflowRuleUpdateSchema>;
export type ApprovalInput = z.infer<typeof approvalCreateSchema>;
export type ApprovalDecision = z.infer<typeof approvalDecisionSchema>;
export type ScheduledTaskInput = z.infer<typeof scheduledTaskCreateSchema>;
export type ScheduledTaskPatch = z.infer<typeof scheduledTaskUpdateSchema>;
