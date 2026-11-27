import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { UsersService } from "./users.service";
import { PrismaService } from "../prisma/prisma.service";
import { assertBranchAccess, scopedBranchId } from "../common/branch-scope";
import { CurrentUser, type AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { Permissions } from "../common/decorators/permissions.decorator";
import { ADMIN_ROLES, isSuperAdminRole, PERMISSIONS } from "../common/permissions";
import { parseBody } from "../common/input-validation";
import { parseDateFilter } from "../common/dto/pagination";
import { clockInSchema, shiftCreateSchema, shiftUpdateSchema, userCreateSchema, userUpdateSchema } from "../common/write-schemas";

@ApiTags("users")
@ApiBearerAuth()
@Controller("users")
export class UsersController {
  constructor(@Inject(UsersService) private readonly users: UsersService, @Inject(PrismaService) private readonly prisma: PrismaService) {}

  private isAdmin(user: AuthenticatedUser | undefined): boolean {
    const role = user?.role?.name ?? "";
    return ADMIN_ROLES.has(role) || ADMIN_ROLES.has(role.toUpperCase());
  }

  private requireBranch(user: AuthenticatedUser | undefined, requested?: string): string {
    const branchId = scopedBranchId(user, requested);
    if (!branchId) throw new BadRequestException("A branchId is required");
    return branchId;
  }

  private scopedBranchPayload(
    input: Record<string, unknown>,
    user: AuthenticatedUser | undefined
  ): Record<string, unknown> {
    const payload = { ...input };
    if (this.isAdmin(user)) return payload;
    // Branch-bound staff are pinned to their own branch whether or not the
    // client supplied a branchId, so they cannot create or move staff elsewhere.
    payload.branchId = this.requireBranch(user);
    return payload;
  }

  private async assertShiftAccess(
    id: string,
    user: AuthenticatedUser | undefined
  ): Promise<{ userId: string; branchId: string }> {
    const shift = await this.prisma.shift.findUnique({
      where: { id },
      select: { userId: true, branchId: true },
    });
    if (!shift) throw new NotFoundException("Shift not found");
    assertBranchAccess(user, shift.branchId);
    return shift;
  }

  @Get()
  @ApiOperation({ summary: "List staff" })
  @Permissions(PERMISSIONS.staff.view)
  async list(
    @Query("branchId") branchId: string | undefined,
    @Query("updatedSince") updatedSince: string | undefined,
    @CurrentUser() user?: AuthenticatedUser
  ) {
    const scope = scopedBranchId(user, branchId);
    const since = parseDateFilter(updatedSince, "updatedSince" as never);
    const users = since
      ? await this.prisma.user.findMany({
          where: { deletedAt: null, ...(scope ? { branchId: scope } : {}), updatedAt: { gt: since } },
          include: { role: true, branch: true },
          orderBy: { name: "asc" },
        })
      : await this.users.list(scope);
    // pinHash is a credential: never let the new column leak through staff list.
    return users.map(({ pinHash: _pinHash, ...safe }) => safe);
  }

  @Get("roles")
  @Permissions(PERMISSIONS.staff.view)
  roles() {
    return this.users.roles();
  }

  @Post()
  @Permissions(PERMISSIONS.staff.create)
  async create(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    const input = parseBody(userCreateSchema, body) as Record<string, unknown>;
    await this.assertRoleAssignable(input.roleId, user);
    return this.users.create(this.scopedBranchPayload(input, user), user?.id);
  }

  @Put(":id")
  @Permissions(PERMISSIONS.staff.update)
  async update(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    await this.assertManageable(id, user);
    const input = parseBody(userUpdateSchema, body) as Record<string, unknown>;
    await this.assertRoleAssignable(input.roleId, user);
    return this.users.update(id, this.scopedBranchPayload(input, user), user?.id);
  }

  @Delete(":id")
  @Permissions(PERMISSIONS.staff.delete)
  async remove(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    await this.assertManageable(id, user);
    return this.users.remove(id, user?.id);
  }

  @Get("shifts")
  @Permissions(PERMISSIONS.staff.view)
  shifts(@Query("branchId") branchId: string | undefined, @CurrentUser() user: AuthenticatedUser) {
    return this.users.shifts(scopedBranchId(user, branchId));
  }

  @Post("shifts")
  @Permissions(PERMISSIONS.staff.manage)
  createShift(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    const input = parseBody(shiftCreateSchema, body);
    const branchId = this.requireBranch(user, input.branchId);
    const userId = this.isAdmin(user) ? input.userId : user?.id;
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
    return this.prisma.shift.create({ data });
  }

  @Put("shifts/:id")
  @Permissions(PERMISSIONS.staff.manage)
  async updateShift(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    const existing = await this.assertShiftAccess(id, user);
    const input = parseBody(shiftUpdateSchema, body);
    const branchId = "branchId" in input ? this.requireBranch(user, input.branchId) : existing.branchId;
    const userId = this.isAdmin(user) && input.userId ? input.userId : existing.userId;
    const data: Prisma.ShiftUncheckedUpdateInput = {
      userId,
      branchId,
      ...(input.startTime ? { startTime: new Date(input.startTime) } : {}),
      ...("endTime" in input ? { endTime: input.endTime ? new Date(input.endTime) : null } : {}),
      ...(input.openingCash !== undefined ? { openingCash: input.openingCash } : {}),
      ...("closingCash" in input ? { closingCash: input.closingCash ?? null } : {}),
      ...(input.status ? { status: input.status } : {}),
    };
    return this.prisma.shift.update({ where: { id }, data });
  }

  @Get("attendance")
  @Permissions(PERMISSIONS.staff.view)
  attendance(@Query("userId") userId: string | undefined, @CurrentUser() user?: AuthenticatedUser) {
    // A branch-bound cashier may only see their own attendance; admin may filter by staff.
    return this.users.attendance(this.isAdmin(user) ? userId : user?.id ?? "__none__");
  }

  @Post("attendance/clock-in")
  @Permissions(PERMISSIONS.staff.view)
  async clockIn(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    const input = parseBody(clockInSchema, body);
    const role = user?.role?.name ?? "";
    const isAdmin = ADMIN_ROLES.has(role) || ADMIN_ROLES.has(role.toUpperCase());
    const userId = isAdmin ? input.userId || user?.id : user?.id;
    if (!userId) throw new BadRequestException("A userId is required");
    const open = await this.prisma.attendance.findFirst({ where: { userId, clockOut: null } });
    if (open) throw new ConflictException("Staff member is already clocked in");
    return this.prisma.attendance.create({
      data: { userId, clockIn: input.clockIn ? new Date(input.clockIn) : new Date() },
    });
  }

  @Post("attendance/:id/clock-out")
  @Permissions(PERMISSIONS.staff.view)
  async clockOut(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    const record = await this.prisma.attendance.findUnique({ where: { id } });
    if (!record) throw new BadRequestException("Attendance record not found");
    const role = user?.role?.name ?? "";
    const isAdmin = ADMIN_ROLES.has(role) || ADMIN_ROLES.has(role.toUpperCase());
    if (!isAdmin && record.userId !== user?.id) throw new ForbiddenException("Cannot clock out another staff member");
    if (record.clockOut) throw new ConflictException("Attendance record is already clocked out");
    return this.prisma.attendance.update({ where: { id }, data: { clockOut: new Date() } });
  }

  private async assertRoleAssignable(roleId: unknown, actor: AuthenticatedUser) {
    if (typeof roleId !== "string" || !roleId) return;
    const role = await this.prisma.role.findUnique({ where: { id: roleId } });
    if (role && isSuperAdminRole(role.name) && !isSuperAdminRole(actor?.role?.name)) {
      throw new ForbiddenException("Only a superadmin can assign the superadmin role");
    }
  }

  private async assertManageable(id: string, actor: AuthenticatedUser) {
    if (id === actor?.id) throw new ForbiddenException("Use your profile settings to change your own account");
    const target = await this.prisma.user.findUnique({ where: { id }, include: { role: true } });
    if (!target) throw new NotFoundException("Staff member not found");
    assertBranchAccess(actor, target.branchId);
    if (isSuperAdminRole(target.role?.name) && !isSuperAdminRole(actor?.role?.name)) {
      throw new ForbiddenException("Only a superadmin can manage a superadmin account");
    }
  }
}
