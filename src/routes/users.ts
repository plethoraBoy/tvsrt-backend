import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { Router, type Response } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requirePermission, type AuthRequest } from "../middleware/auth.js";
import { hashPassword } from "../utils/password.js";
import { assertBranchAccess, scopedBranchId } from "../nest/common/branch-scope.js";
import type { AuthenticatedUser } from "../nest/common/decorators/current-user.decorator.js";
import { parseBody } from "../nest/common/input-validation.js";
import { ADMIN_ROLES, isSuperAdminRole, PERMISSIONS } from "../nest/common/permissions.js";
import { PUBLIC_USER_SELECT, toPublicUser } from "../utils/public-user.js";
import {
  clockInSchema,
  shiftCreateSchema,
  shiftUpdateSchema,
  userCreateSchema,
  userUpdateSchema,
} from "../nest/common/write-schemas.js";

const router = Router();
router.use(requireAuth);

type Handler = (req: AuthRequest, res: Response) => Promise<void> | void;

/** Express has no global exception filter, so translate the shared guards here. */
function wrap(handler: Handler) {
  return (req: AuthRequest, res: Response) => {
    Promise.resolve(handler(req, res)).catch((error) => sendError(res, error));
  };
}

function sendError(res: Response, error: unknown): void {
  const status =
    error instanceof BadRequestException
      ? 400
      : error instanceof ForbiddenException
        ? 403
        : error instanceof NotFoundException
          ? 404
          : error instanceof ConflictException
            ? 409
            : 500;
  const message = error instanceof Error ? error.message : "Internal server error";
  res.status(status).json({ statusCode: status, message });
}

function actor(req: AuthRequest): AuthenticatedUser {
  if (!req.user) throw new ForbiddenException("Unauthorized");
  return req.user as AuthenticatedUser;
}

function isAdmin(user: AuthenticatedUser): boolean {
  const role = user.role?.name ?? "";
  return ADMIN_ROLES.has(role) || ADMIN_ROLES.has(role.toUpperCase());
}

function requireBranch(user: AuthenticatedUser, requested?: string): string {
  const branchId = scopedBranchId(user, requested);
  if (!branchId) throw new BadRequestException("A branchId is required");
  return branchId;
}

/** Mirror UsersController: non-admin branch scope is always server-derived. */
function scopedBranchPayload(input: Record<string, unknown>, user: AuthenticatedUser): Record<string, unknown> {
  const payload = { ...input };
  if (!isAdmin(user)) payload.branchId = requireBranch(user);
  return payload;
}

function publicUser(user: any) {
  return toPublicUser(user);
}

async function assertRoleAssignable(roleId: unknown, user: AuthenticatedUser): Promise<void> {
  if (typeof roleId !== "string" || !roleId) return;
  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (role && isSuperAdminRole(role.name) && !isSuperAdminRole(user.role?.name)) {
    throw new ForbiddenException("Only a superadmin can assign the superadmin role");
  }
}

async function assertManageable(id: string, user: AuthenticatedUser): Promise<void> {
  if (id === user.id) throw new ForbiddenException("Use your profile settings to change your own account");
  const target = await prisma.user.findUnique({ where: { id }, include: { role: true } });
  if (!target) throw new NotFoundException("Staff member not found");
  assertBranchAccess(user, target.branchId);
  if (isSuperAdminRole(target.role?.name) && !isSuperAdminRole(user.role?.name)) {
    throw new ForbiddenException("Only a superadmin can manage a superadmin account");
  }
}

router.get(
  "/roles",
  requirePermission(PERMISSIONS.roles.view),
  wrap(async (_req, res) => {
    res.json(await prisma.role.findMany({ include: { rolePerms: { include: { permission: true } } } }));
  })
);

router.get(
  "/",
  requirePermission(PERMISSIONS.staff.view),
  wrap(async (req, res) => {
    const user = actor(req);
    const branchId = scopedBranchId(user, req.query.branchId as string | undefined);
    const users = await prisma.user.findMany({
      where: branchId ? { branchId } : undefined,
      include: { role: true, branch: true },
    });
    res.json(users.map(publicUser));
  })
);

router.post(
  "/",
  requirePermission("manage_staff"),
  wrap(async (req, res) => {
    const user = actor(req);
    const parsed = parseBody(userCreateSchema, req.body);
    await assertRoleAssignable(parsed.roleId, user);
    const { password, ...profile } = parsed;
    const data = {
      ...scopedBranchPayload(profile as Record<string, unknown>, user),
      passwordHash: await hashPassword(password),
    } as Prisma.UserUncheckedCreateInput;
    const created = await prisma.user.create({ data, include: { role: true, branch: true } });
    res.status(201).json(publicUser(created));
  })
);

router.put(
  "/:id",
  requirePermission("manage_staff"),
  wrap(async (req, res) => {
    const user = actor(req);
    await assertManageable(req.params.id, user);
    const parsed = parseBody(userUpdateSchema, req.body);
    const { password, ...profile } = parsed;
    await assertRoleAssignable(profile.roleId, user);
    const data = scopedBranchPayload(profile as Record<string, unknown>, user) as Prisma.UserUncheckedUpdateInput;
    if (password) data.passwordHash = await hashPassword(password);
    const updated = await prisma.user.update({
      where: { id: req.params.id },
      data,
      include: { role: true, branch: true },
    });
    res.json(publicUser(updated));
  })
);

router.delete(
  "/:id",
  requirePermission("manage_staff"),
  wrap(async (req, res) => {
    await assertManageable(req.params.id, actor(req));
    await prisma.user.delete({ where: { id: req.params.id } });
    res.status(204).end();
  })
);

// shifts
router.get(
  "/shifts",
  requirePermission(PERMISSIONS.staff.view),
  wrap(async (req, res) => {
    const user = actor(req);
    const branchId = scopedBranchId(user, req.query.branchId as string | undefined);
    res.json(
      await prisma.shift.findMany({
        where: branchId ? { branchId } : undefined,
        include: { user: { select: PUBLIC_USER_SELECT } },
        orderBy: { startTime: "desc" },
      })
    );
  })
);

router.post(
  "/shifts",
  requirePermission(PERMISSIONS.staff.manage),
  wrap(async (req, res) => {
    const user = actor(req);
    const input = parseBody(shiftCreateSchema, req.body);
    const branchId = requireBranch(user, input.branchId);
    const userId = isAdmin(user) ? input.userId : user.id;
    if (!userId) throw new BadRequestException("A userId is required");
    const data: Prisma.ShiftUncheckedCreateInput = {
      userId,
      branchId,
      startTime: input.startTime ? new Date(input.startTime) : new Date(),
      endTime: input.endTime ? new Date(input.endTime) : null,
      openingCash: input.openingCash ?? 0,
      closingCash: input.closingCash ?? null,
      status: input.status ?? "OPEN",
    };
    res.status(201).json(await prisma.shift.create({ data, include: { user: { select: PUBLIC_USER_SELECT } } }));
  })
);

router.put(
  "/shifts/:id",
  requirePermission(PERMISSIONS.staff.manage),
  wrap(async (req, res) => {
    const user = actor(req);
    const existing = await prisma.shift.findUnique({
      where: { id: req.params.id },
      select: { userId: true, branchId: true },
    });
    if (!existing) throw new NotFoundException("Shift not found");
    assertBranchAccess(user, existing.branchId);
    const input = parseBody(shiftUpdateSchema, req.body);
    const branchId = "branchId" in input ? requireBranch(user, input.branchId) : existing.branchId;
    const userId = isAdmin(user) && input.userId ? input.userId : existing.userId;
    const data: Prisma.ShiftUncheckedUpdateInput = {
      userId,
      branchId,
      ...(input.startTime ? { startTime: new Date(input.startTime) } : {}),
      ...("endTime" in input ? { endTime: input.endTime ? new Date(input.endTime) : null } : {}),
      ...(input.openingCash !== undefined ? { openingCash: input.openingCash } : {}),
      ...("closingCash" in input ? { closingCash: input.closingCash ?? null } : {}),
      ...(input.status ? { status: input.status } : {}),
    };
    res.json(await prisma.shift.update({ where: { id: req.params.id }, data, include: { user: { select: PUBLIC_USER_SELECT } } }));
  })
);

// attendance
router.get(
  "/attendance",
  requirePermission(PERMISSIONS.staff.view),
  wrap(async (req, res) => {
    const user = actor(req);
    const userId = isAdmin(user) ? (req.query.userId as string | undefined) : user.id || "__none__";
    res.json(
      await prisma.attendance.findMany({
        where: userId ? { userId } : undefined,
        include: { user: { select: PUBLIC_USER_SELECT } },
        orderBy: { clockIn: "desc" },
      })
    );
  })
);

router.post(
  "/attendance/clock-in",
  requirePermission(PERMISSIONS.staff.view),
  wrap(async (req, res) => {
    const user = actor(req);
    const input = parseBody(clockInSchema, req.body);
    const userId = isAdmin(user) ? input.userId || user.id : user.id;
    if (!userId) throw new BadRequestException("A userId is required");
    const open = await prisma.attendance.findFirst({ where: { userId, clockOut: null } });
    if (open) throw new ConflictException("Staff member is already clocked in");
    res.status(201).json(
      await prisma.attendance.create({
        data: { userId, clockIn: input.clockIn ? new Date(input.clockIn) : new Date() },
        include: { user: { select: PUBLIC_USER_SELECT } },
      })
    );
  })
);

router.post(
  "/attendance/:id/clock-out",
  requirePermission(PERMISSIONS.staff.view),
  wrap(async (req, res) => {
    const user = actor(req);
    const record = await prisma.attendance.findUnique({ where: { id: req.params.id } });
    if (!record) throw new NotFoundException("Attendance record not found");
    if (!isAdmin(user) && record.userId !== user.id) {
      throw new ForbiddenException("Cannot clock out another staff member");
    }
    if (record.clockOut) throw new ConflictException("Attendance record is already clocked out");
    res.json(await prisma.attendance.update({ where: { id: req.params.id }, data: { clockOut: new Date() } }));
  })
);

export default router;
