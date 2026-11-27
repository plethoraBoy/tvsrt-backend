import { Router, type Request, type Response } from "express";
import { createHash, randomUUID } from "crypto";
import { Logger } from "@nestjs/common";
import {
  codeForStatus,
  resolveRequestLocale,
  translate,
  type Locale,
  type LocaleRequest,
} from "../nest/common/i18n.js";
import { prisma } from "../lib/prisma.js";
import { comparePassword, hashPassword } from "../utils/password.js";
import { signAccess, signRefresh, verifyRefresh } from "../utils/jwt.js";
import { requireAuth } from "../middleware/auth.js";
import { toPublicUser } from "../utils/public-user.js";
import { normalizeLoginIdentifier } from "../utils/user-identifier.js";
import { resolveEffectivePermissions } from "../nest/common/effective-permissions.js";
import { AuditService, type AuditContext } from "../nest/audit/audit.service.js";

const router = Router();
const audit = new AuditService(prisma as never);
const logger = new Logger("ExpressAuth");

const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_LOCK_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_IP_MAX_ATTEMPTS = 100;
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface AttemptState {
  count: number;
  resetAt: number;
  lockedUntil: number;
}

const attempts = new Map<string, AttemptState>();
const dummyHash = hashPassword("invalid-login-placeholder");

function authFailure(res: Response, status: number, key: string, locale: Locale) {
  return res.status(status).json({ code: codeForStatus(status), message: translate(locale, key) });
}

/** Login faults stay inside the controlled auth envelope instead of a raw 500. */
function controlledAuthRoute(handler: (req: Request, res: Response) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    try {
      await handler(req, res);
    } catch (error) {
      logger.warn(`Login failed unexpectedly: ${String(error)}`);
      if (!res.headersSent) {
        await recordAudit("LOGIN_ERROR", "User", null, { identifier: "unknown" }, context(req));
        authFailure(res, 401, "api.errors.invalidCredentials", resolveRequestLocale(req as unknown as LocaleRequest));
      }
    }
  };
}

function context(req: Request): AuditContext {
  return { ip: req.ip, userAgent: req.headers["user-agent"] };
}

async function recordAudit(
  action: string,
  entity: string,
  entityId: string | null,
  details: unknown,
  auditContext: AuditContext = {},
): Promise<void> {
  try {
    await audit.record(action, entity, entityId, details, auditContext);
  } catch (error) {
    logger.warn(`Could not record ${action} audit event: ${String(error)}`);
  }
}

function hash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function rateAllowed(key: string, max: number): boolean {
  const now = Date.now();
  const existing = attempts.get(key);
  if (existing?.lockedUntil && existing.lockedUntil > now) return false;
  const state: AttemptState =
    !existing || existing.resetAt <= now
      ? { count: 0, resetAt: now + RATE_WINDOW_MS, lockedUntil: 0 }
      : existing;
  if (state.count >= max) {
    state.lockedUntil = now + RATE_LOCK_MS;
    attempts.set(key, state);
    return false;
  }
  attempts.set(key, state);
  return true;
}

function rateFailed(key: string, max: number): void {
  const now = Date.now();
  const existing = attempts.get(key);
  const state: AttemptState =
    !existing || existing.resetAt <= now
      ? { count: 0, resetAt: now + RATE_WINDOW_MS, lockedUntil: 0 }
      : existing;
  state.count += 1;
  if (state.count >= max) state.lockedUntil = now + RATE_LOCK_MS;
  attempts.set(key, state);
}

function rateCleared(key: string): void {
  attempts.delete(key);
}

async function revokeFamily(familyId: string): Promise<void> {
  await prisma.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });
}

function tokenPayload(user: { id: string; role: { name: string }; branchId: string | null }) {
  return { sub: user.id, role: user.role.name, branchId: user.branchId };
}

router.post("/login", controlledAuthRoute(async (req, res) => {
  const locale = resolveRequestLocale(req as unknown as LocaleRequest);
  const { email, identifier, password } = req.body ?? {};
  const raw = typeof identifier === "string" ? identifier.trim() : typeof email === "string" ? email.trim() : "";
  if (!raw || typeof password !== "string" || password.length < 8) {
    return authFailure(res, 400, "api.errors.invalidCredentials", locale);
  }

  const normalized = normalizeLoginIdentifier(raw);
  const accountKey = `login:${context(req).ip ?? "unknown-ip"}:${normalized}`;
  const ipKey = `login-ip:${context(req).ip ?? "unknown-ip"}`;
  if (!rateAllowed(accountKey, LOGIN_MAX_ATTEMPTS) || !rateAllowed(ipKey, LOGIN_IP_MAX_ATTEMPTS)) {
    await recordAudit("LOGIN_BLOCKED", "User", null, { identifier: normalized }, context(req));
    return authFailure(res, 429, "api.errors.invalidCredentials", locale);
  }

  const user = await prisma.user.findFirst({
    where: {
      OR: [...(raw ? [{ email: raw }] : []), { email: normalized }, { username: normalized }],
    },
    include: { role: true, branch: true },
  });
  const activeUser = user && user.active && !user.deletedAt ? user : undefined;
  // Always compare against a real bcrypt hash so unknown and disabled accounts
  // take the same time as a wrong password for an active account.
  let matches = false;
  try {
    matches = await comparePassword(password, activeUser?.passwordHash ?? (await dummyHash));
  } catch {
    // A malformed stored hash is treated like a failed password check.
  }
  if (!activeUser || !matches) {
    rateFailed(accountKey, LOGIN_MAX_ATTEMPTS);
    rateFailed(ipKey, LOGIN_IP_MAX_ATTEMPTS);
    await recordAudit(
      "LOGIN_FAILED",
      "User",
      user?.id ?? null,
      {
        identifier: normalized,
        accountState: user ? (user.active && !user.deletedAt ? "password" : "inactive") : "unknown",
      },
      { ...context(req), userId: user?.id ?? null },
    );
    return authFailure(res, 401, "api.errors.invalidCredentials", locale);
  }

  const payload = tokenPayload(activeUser);
  const jti = randomUUID();
  const refreshToken = signRefresh({ ...payload, jti });
  await prisma.refreshToken.create({
    data: {
      userId: activeUser.id,
      jti,
      tokenHash: hash(refreshToken),
      familyId: randomUUID(),
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      ip: context(req).ip ?? null,
      userAgent: context(req).userAgent ?? null,
    },
  });
  await prisma.user.update({ where: { id: activeUser.id }, data: { lastLoginAt: new Date() } });
  rateCleared(accountKey);
  rateCleared(ipKey);
  await recordAudit(
    "LOGIN",
    "User",
    activeUser.id,
    { identifier: normalized },
    { ...context(req), userId: activeUser.id },
  );

  res.json({
    user: {
      ...toPublicUser(activeUser),
      permissions: await resolveEffectivePermissions(prisma as never, activeUser.roleId, activeUser.role.name, activeUser.id, activeUser.branchId),
    },
    accessToken: signAccess(payload),
    refreshToken,
  });
}));

router.post("/refresh", async (req, res) => {
  const locale = resolveRequestLocale(req as unknown as LocaleRequest);
  const token = typeof req.body?.refreshToken === "string" ? req.body.refreshToken : "";
  if (!token) return authFailure(res, 401, "api.errors.invalidRefreshToken", locale);

  try {
    const payload = verifyRefresh(token);
    if (!payload.sub || !payload.jti) throw new Error("invalid payload");
    const record = await prisma.refreshToken.findUnique({ where: { jti: payload.jti } });
    if (
      !record ||
      record.tokenHash !== hash(token) ||
      record.revokedAt ||
      record.expiresAt.getTime() < Date.now()
    ) {
      if (record) await revokeFamily(record.familyId);
      await recordAudit(
        "REFRESH_REUSE_DETECTED",
        "User",
        record?.userId ?? null,
        {},
        { ...context(req), userId: record?.userId ?? null },
      );
      return authFailure(res, 401, "api.errors.invalidRefreshToken", locale);
    }

    const user = await prisma.user.findFirst({
      where: { id: record.userId, active: true, deletedAt: null },
      include: { role: true, branch: true },
    });
    if (!user) {
      await revokeFamily(record.familyId);
      return authFailure(res, 401, "api.errors.invalidRefreshToken", locale);
    }

    const nextPayload = tokenPayload(user);
    const nextJti = randomUUID();
    const nextToken = signRefresh({ ...nextPayload, jti: nextJti });
    const rotated = await prisma.$transaction(async (tx) => {
      const claimed = await tx.refreshToken.updateMany({
        where: { id: record.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (claimed.count !== 1) return false;
      await tx.refreshToken.create({
        data: {
          userId: user.id,
          jti: nextJti,
          tokenHash: hash(nextToken),
          familyId: record.familyId,
          expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
          ip: context(req).ip ?? null,
          userAgent: context(req).userAgent ?? null,
        },
      });
      return true;
    });
    if (!rotated) {
      await revokeFamily(record.familyId);
      await recordAudit(
        "REFRESH_REUSE_DETECTED",
        "User",
        record.userId,
        {},
        { ...context(req), userId: record.userId },
      );
      return authFailure(res, 401, "api.errors.invalidRefreshToken", locale);
    }

    await recordAudit("TOKEN_REFRESHED", "User", user.id, {}, { ...context(req), userId: user.id });
    return res.json({ accessToken: signAccess(nextPayload), refreshToken: nextToken });
  } catch {
    return authFailure(res, 401, "api.errors.invalidRefreshToken", locale);
  }
});

router.post("/logout", async (req, res) => {
  const token = typeof req.body?.refreshToken === "string" ? req.body.refreshToken : "";
  if (token) {
    try {
      const payload = verifyRefresh(token);
      const record = payload.jti
        ? await prisma.refreshToken.findUnique({ where: { jti: payload.jti } })
        : null;
      if (record && record.tokenHash === hash(token)) {
        await revokeFamily(record.familyId);
        await recordAudit(
          "LOGOUT",
          "User",
          record.userId,
          {},
          { ...context(req), userId: record.userId },
        );
      }
    } catch {
      // Logout is idempotent even when the token is invalid or expired.
    }
  }
  res.json({ success: true });
});

router.get("/me", requireAuth, async (req: any, res) => {
  const user = req.user;
  res.json({
    user: {
      ...toPublicUser(user),
      permissions: await resolveEffectivePermissions(prisma as never, user.roleId, user.role?.name, user.id, user.branchId),
    },
  });
});

export default router;
