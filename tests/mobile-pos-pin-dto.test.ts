import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { ValidationPipe } from "@nestjs/common";
import { validateSync } from "class-validator";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AuthController } from "../src/nest/auth/auth.controller.js";
import { AuthService } from "../src/nest/auth/auth.service.js";
import { PinLoginDto } from "../src/nest/auth/dto/pin-login.dto.js";
import { AllExceptionsFilter } from "../src/nest/common/filters/all-exceptions.filter.js";
import { pinLoginSchema } from "../../restaurant-pos/packages/validation/src/index.js";

function dto(value: Partial<PinLoginDto>): PinLoginDto {
  return Object.assign(new PinLoginDto(), value);
}

describe("mobile POS PIN DTO (pure, no DB)", () => {
  it("accepts a 4-8 digit PIN with either identifier", () => {
    expect(validateSync(dto({ userId: "user-1", pin: "1234" }))).toEqual([]);
    expect(validateSync(dto({ username: "cashier", pin: "12345678" }))).toEqual([]);
  });

  it("rejects malformed PINs with the stable validation message", () => {
    for (const pin of ["123", "123456789", "12a4", " 1234"]) {
      const errors = validateSync(dto({ userId: "user-1", pin }));
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].constraints?.matches).toBe("validation.pin.invalid");
    }
  });

  it("matches the shared zod schema used by clients", () => {
    expect(pinLoginSchema.safeParse({ username: "cashier", pin: "1234" }).success).toBe(true);
    expect(pinLoginSchema.safeParse({ pin: "1234" }).success).toBe(false);
    expect(pinLoginSchema.safeParse({ userId: "user-1", pin: "12" }).success).toBe(false);
  });
});

describe("POST /auth/pin-login (mocked service, no DB)", () => {
  let app: INestApplication;
  let pinLogin: ReturnType<typeof vi.fn>;

  beforeAll(async () => {
    pinLogin = vi.fn(async () => ({
      user: { id: "user-1", name: "Cashier", email: "cashier@pos.com", username: "cashier", role: "Cashier", branchId: null, branchName: null, permissions: [] },
      accessToken: "a",
      refreshToken: "r",
    }));
    const module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: { pinLogin } }],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("forwards the resolved identifier and PIN to AuthService", async () => {
    pinLogin.mockClear();
    const response = await request(app.getHttpServer()).post("/auth/pin-login").send({ userId: " user-1 ", pin: "1234" });
    expect(response.status).toBe(200);
    expect(pinLogin).toHaveBeenCalledWith("user-1", undefined, "1234", expect.any(Object));
    expect(response.body).toMatchObject({ accessToken: "a", refreshToken: "r" });
  });

  it("returns the existing 400 envelope for a bad PIN", async () => {
    pinLogin.mockClear();
    const response = await request(app.getHttpServer()).post("/auth/pin-login").send({ username: "cashier", pin: "12" });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ statusCode: 400, code: "validationFailed" });
    expect(pinLogin).not.toHaveBeenCalled();
  });

  it("rejects a PIN request without an identifier", async () => {
    pinLogin.mockClear();
    const response = await request(app.getHttpServer()).post("/auth/pin-login").send({ pin: "1234" });
    expect(response.status).toBe(400);
    expect(pinLogin).not.toHaveBeenCalled();
  });
});
