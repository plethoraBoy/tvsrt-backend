import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { AuditService } from "../audit/audit.service";
import {
  isPageGrantKey,
  isProtectedPageKey,
  PAGE_ACCESS_ACTIONS,
  PAGE_ACCESS_PAGES,
  type PageAccessEffect,
  type PageAccessSubjectType,
} from "../common/page-access";
import { isSuperAdminRole } from "../common/permissions";
import { PrismaService } from "../prisma/prisma.service";
import type {
  PageAccessCopyBody,
  PageAccessResetBody,
  PageAccessUpsertBody,
} from "./page-access.schemas";

type GrantInput = PageAccessUpsertBody["entries"][number];

/**
 * Page-level grants extend the existing role rows and are resolved by
 * `resolveEffectivePermissions`, which every guarded endpoint already uses.
 * The superadmin role and superadmin users can never lose their admin-only
 * keys through this screen, so at least one administrator always keeps access.
 */
@Injectable()
export class PageAccessService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async matrix() {
    const [grants, users, roles, branches, permissions] = await Promise.all([
      this.prisma.pageAccessGrant.findMany({ orderBy: [{ pageKey: "asc" }, { subjectType: "asc" }] }),
      this.prisma.user.findMany({
        where: { active: true, deletedAt: null },
        select: { id: true, name: true, email: true, role: { select: { name: true } }, branchId: true },
        orderBy: { name: "asc" },
      }),
      this.prisma.role.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
      this.prisma.branch.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
      this.prisma.permission.findMany({ select: { key: true, label: true }, orderBy: { key: "asc" } }),
    ]);
    return {
      pages: PAGE_ACCESS_PAGES,
      actions: PAGE_ACCESS_ACTIONS,
      subjects: {
        // USER = individual, ROLE = user group/administrator role,
        // BRANCH = department/team scope (reused, no duplicate org model).
        users: users.map((user) => ({
          id: user.id,
          name: user.name,
          detail: user.email,
          role: user.role.name,
        })),
        roles: roles.map((role) => ({ id: role.id, name: role.name, detail: "" })),
        branches: branches.map((branch) => ({ id: branch.id, name: branch.name, detail: "" })),
      },
      permissions,
      grants,
    };
  }

  async upsert(body: PageAccessUpsertBody, actorId?: string, action?: "PAGE_ACCESS.GRANT" | "PAGE_ACCESS.COPY") {
    for (const entry of body.entries) await this.validate(entry);
    const keys = body.entries.map((entry) => this.key(entry));
    const before = await this.prisma.pageAccessGrant.findMany({
      where: { OR: keys },
    });
    const beforeByKey = new Map(before.map((grant) => [this.grantKey(grant), grant]));

    const saved = await this.prisma.$transaction(
      body.entries.map((entry) =>
        this.prisma.pageAccessGrant.upsert({
          where: { pageKey_permissionKey_subjectType_subjectId: this.key(entry) },
          create: {
            ...entry,
            createdById: actorId,
            updatedById: actorId,
          },
          update: { effect: entry.effect, updatedById: actorId },
        }),
      ),
    );

    for (const grant of saved) {
      const previous = beforeByKey.get(this.grantKey(grant));
      await this.audit.record(
        previous ? "PAGE_ACCESS.UPDATE" : (action ?? "PAGE_ACCESS.GRANT"),
        "PageAccessGrant",
        grant.id,
        { pageKey: grant.pageKey, permissionKey: grant.permissionKey, subjectType: grant.subjectType, subjectId: grant.subjectId },
        { userId: actorId },
        { before: previous ? { effect: previous.effect } : null, after: { effect: grant.effect } },
      );
    }
    return saved;
  }

  async remove(id: string, actorId?: string) {
    const grant = await this.prisma.pageAccessGrant.findUnique({ where: { id } });
    if (!grant) throw new NotFoundException("Page access grant not found");
    await this.assertProtected(grant.subjectType, grant.subjectId, grant.pageKey, grant.permissionKey);
    await this.prisma.pageAccessGrant.delete({ where: { id } });
    await this.audit.record(
      "PAGE_ACCESS.REMOVE",
      "PageAccessGrant",
      id,
      { pageKey: grant.pageKey, permissionKey: grant.permissionKey, subjectType: grant.subjectType, subjectId: grant.subjectId },
      { userId: actorId },
      { before: { effect: grant.effect }, after: null },
    );
    return { success: true };
  }

  async reset(body: PageAccessResetBody, actorId?: string) {
    const where = {
      subjectType: body.subjectType,
      subjectId: body.subjectId,
      ...(body.pageKey ? { pageKey: body.pageKey } : {}),
    };
    await this.assertSubjectExists(body.subjectType, body.subjectId);
    const grants = await this.prisma.pageAccessGrant.findMany({ where });
    for (const grant of grants) {
      await this.assertProtected(grant.subjectType, grant.subjectId, grant.pageKey, grant.permissionKey);
    }
    await this.prisma.pageAccessGrant.deleteMany({ where });
    for (const grant of grants) {
      await this.audit.record(
        "PAGE_ACCESS.RESET",
        "PageAccessGrant",
        grant.id,
        { pageKey: grant.pageKey, permissionKey: grant.permissionKey, subjectType: grant.subjectType, subjectId: grant.subjectId },
        { userId: actorId },
        { before: { effect: grant.effect }, after: null },
      );
    }
    return { removed: grants.length };
  }

  async copy(body: PageAccessCopyBody, actorId?: string) {
    await this.assertSubjectExists(body.from.subjectType, body.from.subjectId);
    await this.assertSubjectExists(body.to.subjectType, body.to.subjectId);
    const source = await this.prisma.pageAccessGrant.findMany({
      where: {
        subjectType: body.from.subjectType,
        subjectId: body.from.subjectId,
        ...(body.pageKey ? { pageKey: body.pageKey } : {}),
      },
    });
    if (!source.length) throw new BadRequestException("No permissions to copy from this subject");
    return this.upsert(
      {
        entries: source.map((grant) => ({
          pageKey: grant.pageKey,
          permissionKey: grant.permissionKey,
          subjectType: body.to.subjectType,
          subjectId: body.to.subjectId,
          effect: grant.effect as PageAccessEffect,
        })),
      },
      actorId,
      "PAGE_ACCESS.COPY",
    );
  }

  private key(entry: GrantInput) {
    return {
      pageKey: entry.pageKey,
      permissionKey: entry.permissionKey,
      subjectType: entry.subjectType,
      subjectId: entry.subjectId,
    };
  }

  private grantKey(grant: { pageKey: string; permissionKey: string; subjectType: string; subjectId: string }) {
    return `${grant.pageKey}|${grant.permissionKey}|${grant.subjectType}|${grant.subjectId}`;
  }

  private async validate(entry: GrantInput) {
    if (!PAGE_ACCESS_PAGES.includes(entry.pageKey)) {
      throw new BadRequestException(`Unknown page: ${entry.pageKey}`);
    }
    if (!isPageGrantKey(entry.pageKey, entry.permissionKey)) {
      throw new BadRequestException(`Permission ${entry.permissionKey} is not valid for page ${entry.pageKey}`);
    }
    await this.assertSubjectExists(entry.subjectType, entry.subjectId);
    await this.assertProtected(entry.subjectType, entry.subjectId, entry.pageKey, entry.permissionKey);
  }

  private async assertSubjectExists(subjectType: PageAccessSubjectType, subjectId: string) {
    const found =
      subjectType === "USER"
        ? await this.prisma.user.findUnique({ where: { id: subjectId }, select: { id: true } })
        : subjectType === "ROLE"
          ? await this.prisma.role.findUnique({ where: { id: subjectId }, select: { id: true } })
          : await this.prisma.branch.findUnique({ where: { id: subjectId }, select: { id: true } });
    if (!found) throw new BadRequestException(`Unknown ${subjectType.toLowerCase()} subject: ${subjectId}`);
  }

  private async assertProtected(
    subjectType: string,
    subjectId: string,
    pageKey: string,
    permissionKey: string,
  ) {
    if (!isProtectedPageKey(pageKey, permissionKey)) return;
    let roleName: string | undefined;
    if (subjectType === "USER") {
      const user = await this.prisma.user.findUnique({
        where: { id: subjectId },
        select: { role: { select: { name: true } } },
      });
      roleName = user?.role.name;
    } else if (subjectType === "ROLE") {
      const role = await this.prisma.role.findUnique({ where: { id: subjectId }, select: { name: true } });
      roleName = role?.name;
    }
    if (isSuperAdminRole(roleName)) {
      throw new ForbiddenException("A superadmin cannot lose administrator access through page permissions");
    }
  }
}
