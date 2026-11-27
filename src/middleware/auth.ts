import type { Request, Response, NextFunction } from "express";
import { codeForStatus, resolveRequestLocale, translate, type LocaleRequest } from "../nest/common/i18n.js";
import { verifyAccess } from "../utils/jwt.js";
import { prisma } from "../lib/prisma.js";
import {
  ADMIN_ONLY_PERMISSIONS,
  hasPermission,
  isSuperAdminRole,
  LEGACY_PERMISSION_MAP,
} from "../nest/common/permissions.js";
import { resolveEffectivePermissions } from "../nest/common/effective-permissions.js";

export interface AuthRequest extends Request {
  user?: any;
}

function reject(res: Response, status: number, key: string, locale: ReturnType<typeof resolveRequestLocale>) {
  return res.status(status).json({ code: codeForStatus(status), message: translate(locale, key) });
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const locale = resolveRequestLocale(req as unknown as LocaleRequest);
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return reject(res, 401, "api.errors.unauthorized", locale);
  try {
    const payload = verifyAccess(token);
    const user = await prisma.user.findFirst({
      where: { id: payload.sub, active: true, deletedAt: null },
      include: { role: true, branch: true },
    });
    if (!user) return reject(res, 401, "api.errors.unauthorized", locale);
    req.user = user;
    next();
  } catch {
    return reject(res, 401, "api.errors.invalidToken", locale);
  }
}

/**
 * Express-side RBAC check. It uses the same Role/Permission/RolePermission
 * rows and effective-permission helper as the Nest guards; no second role
 * system or role-name-only shortcut is permitted.
 */
export function requirePermission(key: string) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    const locale = resolveRequestLocale(req as unknown as LocaleRequest);
    const user = req.user;
    if (!user) return reject(res, 401, "api.errors.unauthorized", locale);

    const roleName: string = user.role?.name ?? "";
    if (ADMIN_ONLY_PERMISSIONS.has(key) && !isSuperAdminRole(roleName)) {
      return reject(res, 403, "api.errors.forbidden", locale);
    }

    try {
      const grants = await resolveEffectivePermissions(prisma as never, user.roleId, roleName, user.id, user.branchId);
      const canonicalKey = LEGACY_PERMISSION_MAP[key] ?? key;
      if (!hasPermission(grants, canonicalKey)) return reject(res, 403, "api.errors.forbidden", locale);
      next();
    } catch {
      return reject(res, 500, "api.errors.internal", locale);
    }
  };
}
