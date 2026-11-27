import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";

import { createHash, randomInt, randomUUID } from "crypto";
import { comparePassword, hashPassword } from "../../utils/password.js";
import { normalizeLoginIdentifier, normalizeUsername } from "../../utils/user-identifier.js";
import { signAccess, signRefresh, verifyAccess, verifyRefresh } from "../../utils/jwt.js";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService, AuditContext } from "../audit/audit.service";
import { MailService } from "../mail/mail.service";
import { resolveEffectivePermissions } from "../common/effective-permissions";
import type { AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { toPublicUser } from "../../utils/public-user.js";

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const PASSWORD_RESET_RESULT = { success: true as const };

// Process-local brute-force protection. The schema has no lockout columns and
// this workstream cannot add tables/migrations, so the counters stay in memory.
// They are deliberately paired with the persisted rotating refresh tokens; a
// restart clears only the throttling window, never an issued session's validity.
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_LOCK_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_IP_MAX_ATTEMPTS = 100;
const RESET_REQUEST_MAX_ATTEMPTS = 3;
const RESET_CONFIRM_MAX_ATTEMPTS = 10;

interface AttemptState {
  count: number;
  resetAt: number;
  lockedUntil: number;
}

interface AccessPayload {
  sub: string;
  role: string;
  branchId: string | null;
  tenantId: string | null;
}

interface RefreshPayload extends AccessPayload {
  jti: string;
}

export interface AuthResponse {
  user: {
    id: string;
    name: string;
    email: string;
    username: string | null;
    role: string;
    branchId: string | null;
    branchName: string | null;
    permissions: string[];
  };
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly attempts = new Map<string, AttemptState>();
  /** Equalises bcrypt cost when the identifier does not resolve to an account. */
  private readonly dummyHash = hashPassword("invalid-login-placeholder");

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(MailService) private readonly mail: MailService
  ) {}

  private hash(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  private rateKey(prefix: string, context: AuditContext, identifier: string): string {
    const ip = context.ip ?? "unknown-ip";
    return `${prefix}:${ip}:${normalizeLoginIdentifier(identifier)}`;
  }

  /** Returns false when the bucket is locked; callers must return a generic error. */
  private rateAllowed(key: string, max: number): boolean {
    const now = Date.now();
    const existing = this.attempts.get(key);
    if (existing?.lockedUntil && existing.lockedUntil > now) return false;
    const state: AttemptState =
      !existing || existing.resetAt <= now
        ? { count: 0, resetAt: now + RATE_WINDOW_MS, lockedUntil: 0 }
        : existing;
    if (state.count >= max) {
      state.lockedUntil = now + RATE_LOCK_MS;
      this.attempts.set(key, state);
      return false;
    }
    this.attempts.set(key, state);
    return true;
  }

  private rateFailed(key: string, max: number): void {
    const now = Date.now();
    const existing = this.attempts.get(key);
    const state: AttemptState =
      !existing || existing.resetAt <= now
        ? { count: 0, resetAt: now + RATE_WINDOW_MS, lockedUntil: 0 }
        : existing;
    state.count += 1;
    if (state.count >= max) state.lockedUntil = now + RATE_LOCK_MS;
    this.attempts.set(key, state);
  }

  private rateCleared(key: string): void {
    this.attempts.delete(key);
  }

  /** Audit writes must never turn a controlled auth failure into a 500. */
  private async recordAudit(
    action: string,
    entity: string,
    entityId: string | null,
    details: unknown,
    context: AuditContext = {},
  ): Promise<void> {
    try {
      await this.audit.record(action, entity, entityId, details, context);
    } catch (error) {
      this.logger.warn(`Could not record ${action} audit event: ${String(error)}`);
    }
  }

  private accessPayload(user: {
    id: string;
    role: { name: string };
    branchId: string | null;
    tenantId?: string | null;
  }): AccessPayload {
    return { sub: user.id, role: user.role.name, branchId: user.branchId, tenantId: user.tenantId ?? null };
  }

  private async issueTokenPair(
    user: { id: string; role: { name: string }; branchId: string | null; tenantId?: string | null },
    familyId: string,
    context: AuditContext,
  ) {
    const payload = this.accessPayload(user);
    const jti = randomUUID();
    const refreshToken = signRefresh({ ...payload, jti });
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        jti,
        tokenHash: this.hash(refreshToken),
        familyId,
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        ip: context.ip ?? null,
        userAgent: context.userAgent ?? null,
      },
    });
    return { accessToken: signAccess(payload), refreshToken };
  }

  /**
   * Look up by the single login field. Both the raw and normalized values are
   * checked so accounts created before email normalization still sign in.
   * Status is checked by the caller so a disabled account can still be audited
   * while receiving the same generic failure as a wrong password.
   */
  private findLoginUser(identifier: string) {
    const normalized = normalizeLoginIdentifier(identifier);
    const raw = identifier.trim();
    return this.prisma.user.findFirst({
      where: {
        OR: [
          ...(raw ? [{ email: raw }] : []),
          { email: normalized },
          { username: normalized },
        ],
      },
      include: { role: true, branch: true },
    });
  }

  async login(identifier: string, password: string, context: AuditContext = {}): Promise<AuthResponse> {
    const invalid = new UnauthorizedException("api.errors.invalidCredentials");
    const throttled = new HttpException("api.errors.invalidCredentials", 429);
    const normalized = normalizeLoginIdentifier(identifier);
    const accountKey = this.rateKey("login", context, normalized);
    const ipKey = `login-ip:${context.ip ?? "unknown-ip"}`;

    if (!this.rateAllowed(accountKey, LOGIN_MAX_ATTEMPTS) || !this.rateAllowed(ipKey, LOGIN_IP_MAX_ATTEMPTS)) {
      await this.recordAudit("LOGIN_BLOCKED", "User", null, { identifier: normalized }, context);
      throw throttled;
    }

    let familyId: string | null = null;
    try {
      const user = await this.findLoginUser(identifier);
      const activeUser = user && user.active && !user.deletedAt ? user : undefined;
      // Always run a bcrypt comparison so the response time does not disclose
      // whether the identifier exists or the account is disabled.
      let matches = false;
      try {
        matches = await comparePassword(password ?? "", activeUser?.passwordHash ?? (await this.dummyHash));
      } catch {
        // A malformed stored hash is treated like a failed password check.
      }
      if (!activeUser || !matches) {
        for (const key of [accountKey, ipKey]) this.rateFailed(key, key === ipKey ? LOGIN_IP_MAX_ATTEMPTS : LOGIN_MAX_ATTEMPTS);
        await this.recordAudit(
          "LOGIN_FAILED",
          "User",
          user?.id ?? null,
          { identifier: normalized, accountState: user ? (user.active && !user.deletedAt ? "password" : "inactive") : "unknown" },
          { ...context, userId: user?.id ?? null },
        );
        throw invalid;
      }

      familyId = randomUUID();
      const tokens = await this.issueTokenPair(activeUser, familyId, context);
      await this.prisma.user.update({ where: { id: activeUser.id }, data: { lastLoginAt: new Date() } });
      for (const key of [accountKey, ipKey]) this.rateCleared(key);
      await this.recordAudit("LOGIN", "User", activeUser.id, { identifier: normalized }, { ...context, userId: activeUser.id });

      return {
        user: {
          id: activeUser.id,
          name: activeUser.name,
          email: activeUser.email,
          username: activeUser.username ?? null,
          role: activeUser.role.name,
          branchId: activeUser.branchId,
          branchName: activeUser.branch?.name ?? null,
          permissions: await resolveEffectivePermissions(this.prisma, activeUser.roleId, activeUser.role.name, activeUser.id, activeUser.branchId),
        },
        ...tokens,
      };
    } catch (error) {
      if (error === invalid) throw error;
      // A Prisma timeout, serialization fault, or other unexpected failure must
      // not leak an internal 500 from the login endpoint.
      this.logger.warn(`Login failed unexpectedly: ${String(error)}`);
      if (familyId) {
        try {
          await this.prisma.refreshToken.updateMany({
            where: { familyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        } catch (revokeError) {
          this.logger.warn(`Could not roll back login token family: ${String(revokeError)}`);
        }
      }
      await this.recordAudit("LOGIN_ERROR", "User", null, { identifier: normalized }, context);
      throw invalid;
    }
  }

  /**
   * Mobile kiosk sign-in with an optional short PIN. The response shape is the
   * same as password login, and the token pair comes from the same issuer so
   * refresh/reuse detection and permissions behave identically.
   */
  async pinLogin(
    userId: string | undefined,
    username: string | undefined,
    pin: string,
    context: AuditContext = {}
  ): Promise<AuthResponse> {
    const invalid = new UnauthorizedException("api.errors.invalidCredentials");
    const throttled = new HttpException("api.errors.invalidCredentials", 429);
    const id = userId?.trim() || normalizeUsername(username ?? "");
    if (!id) throw new BadRequestException("validation.pinLogin.identifierRequired");

    const accountKey = this.rateKey("pin-login", context, id);
    const ipKey = `pin-login-ip:${context.ip ?? "unknown-ip"}`;
    if (!this.rateAllowed(accountKey, LOGIN_MAX_ATTEMPTS) || !this.rateAllowed(ipKey, LOGIN_IP_MAX_ATTEMPTS)) {
      await this.recordAudit("PIN_LOGIN_BLOCKED", "User", null, { identifier: id }, context);
      throw throttled;
    }

    let familyId: string | null = null;
    try {
      const include = { role: true, branch: true } as const;
      const user = userId
        ? await this.prisma.user.findFirst({ where: { id: userId.trim() }, include })
        : await this.prisma.user.findFirst({ where: { username: normalizeUsername(username ?? "") }, include });
      const activeUser = user && user.active && !user.deletedAt && user.pinHash ? user : undefined;
      // Equalise bcrypt cost for unknown/disabled accounts and accounts without a PIN.
      let matches = false;
      try {
        matches = await comparePassword(pin ?? "", activeUser?.pinHash ?? (await this.dummyHash));
      } catch {
        // A malformed stored hash is treated like a failed PIN check.
      }
      if (!activeUser || !matches) {
        for (const key of [accountKey, ipKey]) this.rateFailed(key, key === ipKey ? LOGIN_IP_MAX_ATTEMPTS : LOGIN_MAX_ATTEMPTS);
        await this.recordAudit(
          "PIN_LOGIN_FAILED",
          "User",
          user?.id ?? null,
          { identifier: id, accountState: user ? (activeUser ? "pin" : "inactive") : "unknown" },
          { ...context, userId: user?.id ?? null },
        );
        throw invalid;
      }

      familyId = randomUUID();
      const tokens = await this.issueTokenPair(activeUser, familyId, context);
      await this.prisma.user.update({ where: { id: activeUser.id }, data: { lastLoginAt: new Date() } });
      for (const key of [accountKey, ipKey]) this.rateCleared(key);
      await this.recordAudit("PIN_LOGIN", "User", activeUser.id, { identifier: id }, { ...context, userId: activeUser.id });

      const publicUser = toPublicUser(activeUser);
      return {
        user: {
          ...publicUser,
          role: activeUser.role.name,
          permissions: await resolveEffectivePermissions(this.prisma, activeUser.roleId, activeUser.role.name, activeUser.id, activeUser.branchId),
        },
        ...tokens,
      };
    } catch (error) {
      if (error === invalid || error === throttled) throw error;
      this.logger.warn(`PIN login failed unexpectedly: ${String(error)}`);
      if (familyId) {
        try {
          await this.prisma.refreshToken.updateMany({
            where: { familyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        } catch (revokeError) {
          this.logger.warn(`Could not roll back PIN login token family: ${String(revokeError)}`);
        }
      }
      await this.recordAudit("PIN_LOGIN_ERROR", "User", null, { identifier: id }, context);
      throw invalid;
    }
  }

  /** Returns the same result whether or not the account exists (no enumeration). */
  async requestPasswordReset(email: string, context: AuditContext = {}): Promise<{ success: true }> {
    const normalized = normalizeLoginIdentifier(email);
    const rateKey = this.rateKey("reset-request", context, normalized);
    if (!this.rateAllowed(rateKey, RESET_REQUEST_MAX_ATTEMPTS)) {
      await this.recordAudit("PASSWORD_RESET_THROTTLED", "User", null, { email: normalized }, context);
      return PASSWORD_RESET_RESULT;
    }
    this.rateFailed(rateKey, RESET_REQUEST_MAX_ATTEMPTS);

    const user = await this.prisma.user.findFirst({
      where: { active: true, deletedAt: null, OR: [{ email }, { email: normalized }] },
    });
    if (!user) {
      await this.dummyHash;
      return PASSWORD_RESET_RESULT;
    }

    const recent = await this.prisma.passwordResetOtp.findFirst({
      where: { userId: user.id, createdAt: { gte: new Date(Date.now() - OTP_RESEND_COOLDOWN_MS) } },
    });
    if (recent) return PASSWORD_RESET_RESULT;

    await this.prisma.passwordResetOtp.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });

    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const record = await this.prisma.passwordResetOtp.create({
      data: {
        userId: user.id,
        email: normalized,
        codeHash: await hashPassword(code),
        expiresAt: new Date(Date.now() + OTP_TTL_MS),
      },
    });

    try {
      await this.mail.sendPasswordResetOtp(user.email, code);
      await this.recordAudit("PASSWORD_RESET_REQUESTED", "User", user.id, { email: normalized }, { ...context, userId: user.id });
    } catch (error) {
      // Do not leave an undeliverable code active; the user can request another.
      await this.prisma.passwordResetOtp.update({ where: { id: record.id }, data: { usedAt: new Date() } });
      this.logger.error(`Could not deliver password reset code to ${normalized}: ${String(error)}`);
    }

    return PASSWORD_RESET_RESULT;
  }

  async confirmPasswordReset(email: string, otp: string, newPassword: string, context: AuditContext = {}): Promise<{ success: true }> {
    const invalid = new BadRequestException("validation.passwordReset.invalid");
    const normalized = normalizeLoginIdentifier(email);
    const rateKey = this.rateKey("reset-confirm", context, normalized);
    if (!this.rateAllowed(rateKey, RESET_CONFIRM_MAX_ATTEMPTS)) {
      await this.recordAudit("PASSWORD_RESET_THROTTLED", "User", null, { email: normalized }, context);
      throw invalid;
    }
    const user = await this.prisma.user.findFirst({
      where: { active: true, deletedAt: null, OR: [{ email }, { email: normalized }] },
    });
    const fail = async () => {
      this.rateFailed(rateKey, RESET_CONFIRM_MAX_ATTEMPTS);
      await this.recordAudit("PASSWORD_RESET_FAILED", "User", user?.id ?? null, { email: normalized }, context);
      throw invalid;
    };
    if (!user) return fail();

    const record = await this.prisma.passwordResetOtp.findFirst({
      where: {
        userId: user.id,
        email: normalized,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
    });
    if (!record || record.attempts >= OTP_MAX_ATTEMPTS) return fail();

    if (!(await comparePassword(otp, record.codeHash))) {
      await this.prisma.passwordResetOtp.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
      return fail();
    }

    const claimed = await this.prisma.$transaction(async (tx) => {
      const update = await tx.passwordResetOtp.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (update.count !== 1) return false;
      await tx.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(newPassword) } });
      // A password reset ends all existing sessions for this staff member.
      await tx.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
      return true;
    });
    if (!claimed) return fail();

    this.rateCleared(rateKey);
    await this.recordAudit("PASSWORD_RESET_COMPLETED", "User", user.id, { email: normalized }, { ...context, userId: user.id });
    return PASSWORD_RESET_RESULT;
  }

  async refresh(refreshToken: string, context: AuditContext = {}): Promise<{ accessToken: string; refreshToken: string }> {
    let payload: RefreshPayload;
    try {
      payload = verifyRefresh(refreshToken) as RefreshPayload;
      if (!payload.sub || !payload.jti) throw new Error("invalid payload");
    } catch {
      throw new UnauthorizedException("api.errors.invalidRefreshToken");
    }

    const tokenHash = this.hash(refreshToken);
    const [byJti, byHash] = await Promise.all([
      this.prisma.refreshToken.findUnique({ where: { jti: payload.jti } }),
      this.prisma.refreshToken.findUnique({ where: { tokenHash } }),
    ]);
    const record = byJti ?? byHash;
    if (!record) throw new UnauthorizedException("api.errors.invalidRefreshToken");

    // Persisted hash differs or token was already used => family compromise.
    if (record.tokenHash !== tokenHash || record.revokedAt || record.expiresAt.getTime() < Date.now()) {
      await this.revokeFamily(record.familyId);
      await this.recordAudit("REFRESH_REUSE_DETECTED", "User", record.userId, {}, { ...context, userId: record.userId });
      throw new UnauthorizedException("api.errors.invalidRefreshToken");
    }

    const user = await this.prisma.user.findFirst({
      where: { id: record.userId, active: true, deletedAt: null },
      include: { role: true, branch: true },
    });
    if (!user) {
      await this.revokeFamily(record.familyId);
      throw new UnauthorizedException("api.errors.invalidRefreshToken");
    }

    // Rotate inside a transaction so a concurrent reuse cannot both succeed.
    const rotated = await this.prisma.$transaction(async (tx) => {
      const current = await tx.refreshToken.findUnique({ where: { id: record.id } });
      if (!current || current.revokedAt) {
        await tx.refreshToken.updateMany({ where: { familyId: record.familyId }, data: { revokedAt: new Date() } });
        return null;
      }
      await tx.refreshToken.update({ where: { id: record.id }, data: { revokedAt: new Date() } });
      const jti = randomUUID();
      const nextToken = signRefresh({ ...this.accessPayload(user), jti });
      await tx.refreshToken.create({
        data: {
          userId: user.id,
          jti,
          tokenHash: this.hash(nextToken),
          familyId: record.familyId,
          expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
          ip: context.ip ?? null,
          userAgent: context.userAgent ?? null,
        },
      });
      return { accessToken: signAccess(this.accessPayload(user)), refreshToken: nextToken };
    });

    if (!rotated) {
      await this.recordAudit("REFRESH_REUSE_DETECTED", "User", record.userId, {}, { ...context, userId: record.userId });
      throw new UnauthorizedException("api.errors.invalidRefreshToken");
    }
    await this.recordAudit("TOKEN_REFRESHED", "User", user.id, {}, { ...context, userId: user.id });
    return rotated;
  }

  async logout(refreshToken: string, context: AuditContext = {}): Promise<{ success: true }> {
    try {
      const payload = verifyRefresh(refreshToken) as RefreshPayload;
      const record = await this.prisma.refreshToken.findUnique({ where: { jti: payload.jti } });
      if (record && record.tokenHash === this.hash(refreshToken)) {
        await this.revokeFamily(record.familyId);
        await this.recordAudit("LOGOUT", "User", record.userId, {}, { ...context, userId: record.userId });
      }
    } catch {
      // Logout is idempotent even for an invalid token.
    }
    return { success: true };
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async me(user: AuthenticatedUser) {
    const publicUser = toPublicUser(user);
    return {
      user: {
        ...publicUser,
        permissions: await resolveEffectivePermissions(this.prisma, user.roleId, publicUser.role, user.id, user.branchId),
      },
    };
  }

  verifyAccess(token: string) {
    return verifyAccess(token);
  }
}
