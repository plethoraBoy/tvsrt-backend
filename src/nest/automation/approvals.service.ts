import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { ApprovalRequest } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import type { AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { PrismaService } from "../prisma/prisma.service";
import type { ApprovalDecision, ApprovalInput } from "./automation.schemas";
import {
  assertRecordBranch,
  iso,
  readBranchFilter,
  requireActor,
  requireWriteBranch,
} from "./automation.util";

export interface ApprovalRecord {
  id: string;
  subject: string;
  description: string | null;
  status: string;
  requestedById: string;
  approverId: string | null;
  ruleId: string | null;
  decision: string | null;
  comment: string | null;
  decidedAt: string | null;
  branchId: string;
  createdAt: string;
  updatedAt: string;
}

interface ListQuery {
  branchId?: string;
  status?: "PENDING" | "APPROVED" | "REJECTED";
}

@Injectable()
export class ApprovalsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService
  ) {}

  private toRecord(approval: ApprovalRequest): ApprovalRecord {
    return {
      id: approval.id,
      subject: approval.subject,
      description: approval.description,
      status: approval.status,
      requestedById: approval.requestedById,
      approverId: approval.approverId,
      ruleId: approval.ruleId,
      decision: approval.decision,
      comment: approval.comment,
      decidedAt: iso(approval.decidedAt),
      branchId: approval.branchId,
      createdAt: approval.createdAt.toISOString(),
      updatedAt: approval.updatedAt.toISOString(),
    };
  }

  private async findForUser(id: string, user: AuthenticatedUser | undefined): Promise<ApprovalRequest> {
    requireActor(user);
    const approval = await this.prisma.approvalRequest.findUnique({ where: { id } });
    if (!approval) throw new NotFoundException("Approval request not found");
    assertRecordBranch(user, approval.branchId);
    return approval;
  }

  async list(user: AuthenticatedUser | undefined, query: ListQuery = {}): Promise<ApprovalRecord[]> {
    const branchId = readBranchFilter(user, query.branchId);
    const rows = await this.prisma.approvalRequest.findMany({
      where: {
        ...(branchId ? { branchId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      orderBy: { createdAt: "desc" },
    });
    return rows.map((row) => this.toRecord(row));
  }

  async create(input: ApprovalInput, user: AuthenticatedUser | undefined): Promise<ApprovalRecord> {
    const actor = requireActor(user);
    const branchId = requireWriteBranch(actor, input.branchId);

    if (input.approverId) {
      const approver = await this.prisma.user.findUnique({ where: { id: input.approverId } });
      if (!approver) throw new NotFoundException("Approver not found");
      if (approver.branchId && approver.branchId !== branchId) {
        throw new ForbiddenException("Cross-branch approver is not allowed");
      }
      // A request that names its creator as approver could never be decided.
      if (approver.id === actor.id) throw new ForbiddenException("Self-approval is not allowed");
    }
    if (input.ruleId) {
      const rule = await this.prisma.workflowRule.findUnique({ where: { id: input.ruleId } });
      if (!rule) throw new NotFoundException("Workflow rule not found");
      assertRecordBranch(actor, rule.branchId);
      if (rule.branchId !== branchId) throw new ForbiddenException("Cross-branch rule is not allowed");
    }

    const approval = await this.prisma.approvalRequest.create({
      data: {
        subject: input.subject,
        description: input.description ?? null,
        branchId,
        requestedById: actor.id,
        approverId: input.approverId ?? null,
        ruleId: input.ruleId ?? null,
      },
    });
    await this.audit.record(
      "approval.create",
      "approval-request",
      approval.id,
      { branchId, subject: approval.subject, approverId: approval.approverId, ruleId: approval.ruleId },
      { userId: actor.id }
    );
    return this.toRecord(approval);
  }

  /**
   * The `@Permissions("approvals.manage")` decorator enforces the role gate;
   * this method enforces state and self-approval rules that RBAC cannot express.
   */
  async decide(
    id: string,
    input: ApprovalDecision,
    user: AuthenticatedUser | undefined
  ): Promise<ApprovalRecord> {
    const actor = requireActor(user);
    const approval = await this.findForUser(id, actor);
    if (approval.status !== "PENDING") throw new ConflictException("Approval request is already decided");
    if (approval.requestedById === actor.id) throw new ForbiddenException("Self-approval is not allowed");
    if (approval.approverId && approval.approverId !== actor.id) {
      throw new ForbiddenException("Only the assigned approver may decide this request");
    }

    const updated = await this.prisma.approvalRequest.update({
      where: { id },
      data: {
        status: input.decision === "APPROVE" ? "APPROVED" : "REJECTED",
        decision: input.decision,
        comment: input.comment ?? null,
        decidedAt: new Date(),
      },
    });
    await this.audit.record(
      "approval.decide",
      "approval-request",
      id,
      {
        branchId: approval.branchId,
        decision: input.decision,
        comment: input.comment ?? null,
        approverId: actor.id,
      },
      { userId: actor.id },
      {
        before: { status: approval.status, decision: approval.decision },
        after: { status: updated.status, decision: updated.decision },
      }
    );
    return this.toRecord(updated);
  }
}
