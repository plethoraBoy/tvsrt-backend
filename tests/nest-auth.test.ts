import "reflect-metadata";
import { UnauthorizedException } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AuthModule } from "../src/nest/auth/auth.module.js";
import { AuthService } from "../src/nest/auth/auth.service.js";
import { AuditModule } from "../src/nest/audit/audit.module.js";
import { PrismaModule } from "../src/nest/prisma/prisma.module.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";
import { verifyRefresh } from "../src/utils/jwt.js";

describe("Nest auth refresh rotation", () => {
  let moduleRef: TestingModule;
  let auth: AuthService;
  let prisma: PrismaService;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [PrismaModule, AuditModule, AuthModule],
    }).compile();
    auth = moduleRef.get(AuthService);
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  it("rotates the refresh token and revokes the entire family on reuse", async () => {
    const login = await auth.login("cashier@pos.com", "password123");
    const firstJti = (verifyRefresh(login.refreshToken) as { jti: string }).jti;

    const rotated = await auth.refresh(login.refreshToken);
    const secondJti = (verifyRefresh(rotated.refreshToken) as { jti: string }).jti;
    expect(rotated.refreshToken).not.toBe(login.refreshToken);
    expect(secondJti).not.toBe(firstJti);

    const used = await prisma.refreshToken.findUnique({ where: { jti: firstJti } });
    expect(used?.revokedAt).toBeTruthy();

    await expect(auth.refresh(login.refreshToken)).rejects.toThrow(UnauthorizedException);
    const successor = await prisma.refreshToken.findUnique({ where: { jti: secondJti } });
    expect(successor?.revokedAt).toBeTruthy();
  });

  it("rejects invalid credentials", async () => {
    await expect(auth.login("admin@pos.com", "wrong-password")).rejects.toThrow(UnauthorizedException);
  });
});
