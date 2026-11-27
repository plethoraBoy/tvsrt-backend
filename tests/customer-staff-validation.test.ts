import "reflect-metadata";
import { BadRequestException, ConflictException } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CommonModule } from "../src/nest/common/common.module.js";
import { CustomersController } from "../src/nest/customers/customers.controller.js";
import { CustomersModule } from "../src/nest/customers/customers.module.js";
import { PrismaModule } from "../src/nest/prisma/prisma.module.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";
import { UsersController } from "../src/nest/users/users.controller.js";
import { UsersModule } from "../src/nest/users/users.module.js";

describe("customer and staff input validation", () => {
  let moduleRef: TestingModule;
  let customers: CustomersController;
  let users: UsersController;
  let prisma: PrismaService;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, CommonModule, CustomersModule, UsersModule],
    }).compile();
    customers = moduleRef.get(CustomersController);
    users = moduleRef.get(UsersController);
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  it("rejects loyalty redemption beyond the available balance", async () => {
    const customer = await prisma.customer.findFirstOrThrow({ where: { phone: "9999999999" } });
    await expect(
      customers.loyalty(customer.id, { points: 999999, type: "REDEEM" })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects feedback with an invalid rating or empty comment", async () => {
    await expect(customers.feedback({ rating: 0, comment: "Too low" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(customers.feedback({ rating: 4, comment: "   " })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("prevents duplicate open attendance records", async () => {
    const user = await prisma.user.findFirstOrThrow();
    await prisma.attendance.deleteMany({ where: { userId: user.id } });
    const actor = {
      id: "validator",
      email: "validator@pos.com",
      name: "Validator",
      roleId: "role-admin",
      role: { id: "role-admin", name: "SUPER_ADMIN" },
      branchId: null,
    };
    await users.clockIn({ userId: user.id }, actor);
    await expect(users.clockIn({ userId: user.id }, actor)).rejects.toBeInstanceOf(ConflictException);
    await prisma.attendance.deleteMany({ where: { userId: user.id } });
  });
});
