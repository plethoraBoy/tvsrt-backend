import "reflect-metadata";
import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AuthModule } from "../src/nest/auth/auth.module.js";
import { AuthService } from "../src/nest/auth/auth.service.js";
import { AuditModule } from "../src/nest/audit/audit.module.js";
import { MailService } from "../src/nest/mail/mail.service.js";
import { PrismaModule } from "../src/nest/prisma/prisma.module.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";
import { hashPassword } from "../src/utils/password.js";

describe("email OTP password reset", () => {
  let moduleRef: TestingModule;
  let auth: AuthService;
  let prisma: PrismaService;
  let sentCode = "";
  const email = "otp-reset@pos.com";

  const sendPasswordResetOtp = vi.fn(async (_to: string, code: string) => {
    sentCode = code;
  });

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [PrismaModule, AuditModule, AuthModule],
    })
      .overrideProvider(MailService)
      .useValue({ sendPasswordResetOtp })
      .compile();
    auth = moduleRef.get(AuthService);
    prisma = moduleRef.get(PrismaService);

    // Use an isolated account so this test never mutates seeded login credentials.
    const role = await prisma.role.findFirstOrThrow();
    await prisma.user.upsert({
      where: { email },
      update: { passwordHash: await hashPassword("password123"), active: true, deletedAt: null },
      create: {
        email,
        username: "otp_user",
        name: "OTP Reset Test",
        passwordHash: await hashPassword("password123"),
        roleId: role.id,
      },
    });
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  it("emails a hashed one-time code and uses it exactly once", async () => {
    const user = await prisma.user.findFirstOrThrow({ where: { email } });
    await prisma.passwordResetOtp.deleteMany({ where: { userId: user.id } });

    await expect(auth.requestPasswordReset(email)).resolves.toEqual({ success: true });
    expect(sendPasswordResetOtp).toHaveBeenCalledTimes(1);
    expect(sentCode).toMatch(/^\d{6}$/);
    expect(sendPasswordResetOtp.mock.calls[0][0]).toBe(email);

    const record = await prisma.passwordResetOtp.findFirstOrThrow({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    });
    expect(record.codeHash).not.toBe(sentCode);
    expect(record.email).toBe(email);

    const wrongCode = sentCode === "999999" ? "000000" : "999999";
    await expect(auth.confirmPasswordReset(email, wrongCode, "new-password-123")).rejects.toBeInstanceOf(
      BadRequestException,
    );

    await expect(auth.confirmPasswordReset(email, sentCode, "new-password-123")).resolves.toEqual({ success: true });
    await expect(auth.login(email, "password123")).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(auth.login(email, "new-password-123")).resolves.toMatchObject({
      user: { email, username: "otp_user" },
    });

    await expect(auth.confirmPasswordReset(email, sentCode, "another-password")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("does not reveal whether an email exists", async () => {
    await expect(auth.requestPasswordReset("nobody@pos.com")).resolves.toEqual({ success: true });
    expect(sendPasswordResetOtp).toHaveBeenCalledTimes(1);
    await expect(auth.confirmPasswordReset("nobody@pos.com", "123456", "new-password-123")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
