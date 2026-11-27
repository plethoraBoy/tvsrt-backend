import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PrismaService } from "../../prisma/prisma.service";
import { ADMIN_ONLY_PERMISSIONS, hasPermission, isSuperAdminRole } from "../permissions";
import { resolveEffectivePermissions } from "../effective-permissions";
import { PERMISSIONS_KEY } from "../decorators/permissions.decorator";
import type { AuthenticatedUser } from "../decorators/current-user.decorator";

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(PrismaService) private readonly prisma: PrismaService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required?.length) return true;

    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    const user = request.user;
    if (!user) throw new UnauthorizedException("Unauthorized");

    const roleName = user.role?.name ?? "";
    const isAdminOnlyRoute = required.some((permission) => ADMIN_ONLY_PERMISSIONS.has(permission));
    if (isAdminOnlyRoute && !isSuperAdminRole(roleName)) throw new ForbiddenException("Superadmin access required");

    // User override > branch (department/team) > role, with explicit deny winning.
    const grants = await resolveEffectivePermissions(
      this.prisma,
      user.roleId,
      roleName,
      user.id,
      user.branchId,
    );
    const allowed = required.every((permission) => hasPermission(grants, permission));
    if (!allowed) throw new ForbiddenException("Forbidden");
    return true;
  }
}
