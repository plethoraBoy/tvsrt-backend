import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { isSuperAdminRole } from "../common/permissions";

export interface RoleMutation {
  name?: string;
  description?: string;
  permissionKeys?: string[];
}

@Injectable()
export class RolesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService
  ) {}

  listRoles() {
    return this.prisma.role.findMany({
      include: { rolePerms: { include: { permission: true } } },
      orderBy: { name: "asc" },
    });
  }

  listPermissions() {
    return this.prisma.permission.findMany({ orderBy: { key: "asc" } });
  }

  async create(data: RoleMutation, actorId?: string) {
    const name = this.validName(data.name);
    if (isSuperAdminRole(name)) throw new ForbiddenException("The superadmin role cannot be recreated");
    const existing = await this.prisma.role.findUnique({ where: { name } });
    if (existing) throw new ConflictException("A role with this name already exists");

    const role = await this.prisma.role.create({
      data: { name, description: data.description?.trim() || name },
    });
    await this.replacePermissions(role.id, data.permissionKeys ?? [], actorId, false);
    await this.audit.record("CREATE", "Role", role.id, { name }, { userId: actorId });
    return this.getRole(role.id);
  }

  async update(id: string, data: RoleMutation, actorId?: string) {
    const role = await this.getRole(id);
    this.assertMutable(role.name);
    const name = data.name === undefined ? role.name : this.validName(data.name);
    if (isSuperAdminRole(name)) throw new ForbiddenException("The superadmin role cannot be renamed");
    if (name !== role.name) {
      const existing = await this.prisma.role.findUnique({ where: { name } });
      if (existing) throw new ConflictException("A role with this name already exists");
    }

    const updated = await this.prisma.role.update({
      where: { id },
      data: { name, description: data.description?.trim() ?? role.description },
    });
    if (data.permissionKeys) await this.replacePermissions(id, data.permissionKeys, actorId, false);
    await this.audit.record("UPDATE", "Role", id, { name }, { userId: actorId });
    return this.getRole(updated.id);
  }

  async setPermissions(id: string, permissionKeys: string[], actorId?: string) {
    const role = await this.getRole(id);
    this.assertMutable(role.name);
    await this.replacePermissions(id, permissionKeys, actorId, true);
    return this.getRole(id);
  }

  async remove(id: string, actorId?: string) {
    const role = await this.getRole(id);
    this.assertMutable(role.name);
    // Soft-deleted users still hold the FK, so they must be counted too.
    const users = await this.prisma.user.count({ where: { roleId: id } });
    if (users > 0) throw new BadRequestException("Reassign or remove the users in this role before deleting it");

    await this.prisma.$transaction([
      this.prisma.rolePermission.deleteMany({ where: { roleId: id } }),
      this.prisma.role.delete({ where: { id } }),
    ]);
    await this.audit.record("DELETE", "Role", id, { name: role.name }, { userId: actorId });
    return { success: true };
  }

  private async getRole(id: string) {
    const role = await this.prisma.role.findUnique({
      where: { id },
      include: { rolePerms: { include: { permission: true } } },
    });
    if (!role) throw new NotFoundException("Role not found");
    return role;
  }

  private assertMutable(roleName: string) {
    if (isSuperAdminRole(roleName)) throw new ForbiddenException("The superadmin role cannot be changed");
  }

  private validName(value: string | undefined): string {
    const name = value?.trim();
    if (!name) throw new BadRequestException("A role name is required");
    return name;
  }

  private async replacePermissions(
    roleId: string,
    permissionKeys: string[],
    actorId: string | undefined,
    audit: boolean
  ) {
    const uniqueKeys = [...new Set(permissionKeys.filter((key) => typeof key === "string" && key.length > 0))];
    const permissions = uniqueKeys.length
      ? await this.prisma.permission.findMany({ where: { key: { in: uniqueKeys } } })
      : [];
    const found = new Set(permissions.map((permission) => permission.key));
    const unknown = uniqueKeys.filter((key) => !found.has(key));
    if (unknown.length) throw new BadRequestException(`Unknown permission keys: ${unknown.join(", ")}`);

    await this.prisma.$transaction([
      this.prisma.rolePermission.deleteMany({ where: { roleId } }),
      ...permissions.map((permission) =>
        this.prisma.rolePermission.create({
          data: { roleId, permissionId: permission.id },
        })
      ),
    ]);
    if (audit) {
      await this.audit.record("UPDATE", "RolePermissions", roleId, { permissionKeys: uniqueKeys }, { userId: actorId });
    }
  }
}
