import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { hashPassword } from "../../utils/password.js";
import { PUBLIC_USER_SELECT } from "../../utils/public-user.js";
import { normalizeUsername } from "../../utils/user-identifier.js";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_PATTERN = /^[a-z0-9._-]{3,30}$/;

type UserInput = Record<string, unknown>;
type UserWithHash = { passwordHash?: unknown };

function withoutPasswordHash<T extends UserWithHash>(user: T): Omit<T, "passwordHash"> {
  const { passwordHash, ...safe } = user;
  void passwordHash;
  return safe;
}

function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

@Injectable()
export class UsersService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService
  ) {}

  async list(branchId?: string) {
    const users = await this.prisma.user.findMany({
      where: { deletedAt: null, ...(branchId ? { branchId } : {}) },
      include: { role: true, branch: true },
      orderBy: { name: "asc" },
    });
    return users.map(withoutPasswordHash);
  }

  roles() {
    return this.prisma.role.findMany({ include: { rolePerms: { include: { permission: true } } } });
  }

  async create(data: UserInput, actorId?: string) {
    const { payload, password, hasPassword } = this.buildPayload(data, true);
    if (!hasPassword) throw new BadRequestException("validation.password.required");
    await this.assertCredentialsAvailable(
      typeof payload.email === "string" ? payload.email : undefined,
      typeof payload.username === "string" ? payload.username : undefined,
    );
    const user = await this.prisma.user.create({
      data: { ...payload, passwordHash: await hashPassword(password) } as Prisma.UserUncheckedCreateInput,
      include: { role: true, branch: true },
    });
    await this.audit.record("CREATE", "User", user.id, { email: user.email, username: user.username }, { userId: actorId });
    return withoutPasswordHash(user);
  }

  async update(id: string, data: UserInput, actorId?: string) {
    const { payload, password, hasPassword } = this.buildPayload(data, false);
    await this.assertCredentialsAvailable(
      typeof payload.email === "string" ? payload.email : undefined,
      typeof payload.username === "string" ? payload.username : undefined,
      id,
    );
    if (hasPassword) payload.passwordHash = await hashPassword(password);
    const user = await this.prisma.user.update({
      where: { id },
      data: payload as Prisma.UserUncheckedUpdateInput,
      include: { role: true, branch: true },
    });
    await this.audit.record("UPDATE", "User", id, { fields: Object.keys(payload) }, { userId: actorId });
    return withoutPasswordHash(user);
  }

  async remove(id: string, actorId?: string) {
    const user = await this.prisma.user.update({ where: { id }, data: { deletedAt: new Date(), active: false } });
    await this.audit.record("DELETE", "User", id, { softDelete: true }, { userId: actorId });
    return withoutPasswordHash(user);
  }

  shifts(branchId?: string) {
    return this.prisma.shift.findMany({
      where: branchId ? { branchId } : {},
      include: { user: { select: PUBLIC_USER_SELECT } },
      orderBy: { startTime: "desc" },
    });
  }

  attendance(userId?: string) {
    return this.prisma.attendance.findMany({
      where: userId ? { userId } : {},
      include: { user: { select: PUBLIC_USER_SELECT } },
      orderBy: { clockIn: "desc" },
    });
  }

  private buildPayload(data: UserInput, creating: boolean) {
    const payload: Record<string, unknown> = {};
    for (const key of ["name", "roleId", "phone", "avatarUrl", "active"] as const) {
      if (key in data) payload[key] = data[key];
    }
    if ("monthlySalary" in data) {
      const raw = data.monthlySalary;
      const salary = typeof raw === "string" && raw.trim() ? Number(raw) : typeof raw === "number" ? raw : NaN;
      if (!Number.isFinite(salary) || salary < 0) throw new BadRequestException("validation.salary.invalid");
      payload.monthlySalary = salary;
    }
    if ("branchId" in data) payload.branchId = trimmed(data.branchId) || null;

    let email: string | undefined;
    if (creating || "email" in data) {
      email = trimmed(data.email).toLowerCase();
      if (!EMAIL_PATTERN.test(email)) throw new BadRequestException("validation.email.invalid");
      payload.email = email;
    }

    let username: string | undefined;
    if ("username" in data) {
      const raw = trimmed(data.username);
      if (!raw) {
        payload.username = null;
      } else {
        username = normalizeUsername(raw);
        if (!USERNAME_PATTERN.test(username)) throw new BadRequestException("validation.username.invalid");
        payload.username = username;
      }
    }

    const password = trimmed(data.password);
    const hasPassword = password.length > 0;
    if (hasPassword && password.length < 8) throw new BadRequestException("validation.password.min");
    if (creating && !roleProvided(data)) throw new BadRequestException("validation.role.required");

    return { payload, password, hasPassword };
  }

  private async assertCredentialsAvailable(email?: string, username?: string, excludeId?: string) {
    const conditions = [];
    if (email) conditions.push({ email });
    if (username) conditions.push({ username });
    if (!conditions.length) return;

    const clash = await this.prisma.user.findFirst({
      where: {
        OR: conditions,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    if (clash) throw new ConflictException("validation.user.credentialsExist");
  }
}

function roleProvided(data: UserInput): boolean {
  return typeof data.roleId === "string" && data.roleId.trim().length > 0;
}
