import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { randomUUID } from "crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createNestApp } from "../src/nest/main.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";
import { PERMISSIONS } from "../src/nest/common/permissions.js";

describe("Nest API", () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createNestApp();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("serves Swagger UI at /docs", async () => {
    const res = await request(app.getHttpServer()).get("/docs");
    expect(res.status).toBe(200);
  });

  it("authenticates and exposes protected routes", async () => {
    const login = await request(app.getHttpServer())
      .post("/api/auth/login")
      .send({ email: "admin@pos.com", password: "password123" });
    expect(login.status).toBe(200);
    expect(login.body.accessToken).toBeTruthy();

    const me = await request(app.getHttpServer())
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${login.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("admin@pos.com");
    expect(me.body.user).not.toHaveProperty("passwordHash");
    expect(me.body.user).not.toHaveProperty("roleId");
    expect(Object.keys(me.body.user).sort()).toEqual(
      ["branchId", "branchName", "email", "id", "name", "permissions", "role", "username"].sort()
    );
    expect(me.body.user.username).toBe("admin");
    expect(me.body.user.permissions).toContain(PERMISSIONS.roles.view);
  });

  it("signs in with a username as well as an email", async () => {
    const byUsername = await request(app.getHttpServer())
      .post("/api/auth/login")
      .send({ identifier: "admin", password: "password123" });
    expect(byUsername.status).toBe(200);
    expect(byUsername.body.user.email).toBe("admin@pos.com");

    const byEmail = await request(app.getHttpServer())
      .post("/api/auth/login")
      .send({ identifier: "ADMIN@POS.COM", password: "password123" });
    expect(byEmail.status).toBe(200);
    expect(byEmail.body.user.email).toBe("admin@pos.com");
  });

  it("rejects unauthenticated access", async () => {
    const res = await request(app.getHttpServer()).get("/api/auth/me");
    expect(res.status).toBe(401);
  });

  it("restricts role management endpoints to superadmins", async () => {
    const adminLogin = await request(app.getHttpServer())
      .post("/api/auth/login")
      .send({ email: "admin@pos.com", password: "password123" });
    const roles = await request(app.getHttpServer())
      .get("/api/roles")
      .set("Authorization", `Bearer ${adminLogin.body.accessToken}`);
    expect(roles.status).toBe(200);
    expect(Array.isArray(roles.body)).toBe(true);
    expect(roles.body.some((role: { name: string }) => role.name === "Super Admin")).toBe(true);

    const cashierLogin = await request(app.getHttpServer())
      .post("/api/auth/login")
      .send({ email: "cashier@pos.com", password: "password123" });
    const denied = await request(app.getHttpServer())
      .get("/api/roles")
      .set("Authorization", `Bearer ${cashierLogin.body.accessToken}`);
    expect(denied.status).toBe(403);
  });

  it("forwards Idempotency-Key on refunds so retries do not double-refund", async () => {
    const prisma = app.get(PrismaService);
    const login = await request(app.getHttpServer())
      .post("/api/auth/login")
      .send({ email: "admin@pos.com", password: "password123" });
    const token = login.body.accessToken as string;

    const branch = await request(app.getHttpServer()).get("/api/branches").set("Authorization", `Bearer ${token}`);
    const menu = await request(app.getHttpServer()).get("/api/menu-items").set("Authorization", `Bearer ${token}`);
    const order = await request(app.getHttpServer())
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", randomUUID())
      .send({ branchId: branch.body[0].id, type: "COUNTER", items: [{ menuItemId: menu.body[0].id, quantity: 1 }] });
    expect(order.status).toBe(201);

    const payment = await request(app.getHttpServer())
      .post("/api/payments")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", randomUUID())
      .send({ orderId: order.body.id, method: "CASH", amount: String(order.body.total) });
    expect(payment.status).toBe(201);

    const refundKey = randomUUID();
    const payload = { orderId: order.body.id, amount: String(order.body.total), reason: "HTTP idempotent refund" };
    const first = await request(app.getHttpServer())
      .post("/api/payments/refund")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", refundKey)
      .send(payload);
    const replay = await request(app.getHttpServer())
      .post("/api/payments/refund")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", refundKey)
      .send(payload);

    expect(first.status).toBe(201);
    expect(replay.status).toBe(201);
    expect(replay.body.id).toBe(first.body.id);
    expect(await prisma.refund.count({ where: { orderId: order.body.id } })).toBe(1);
  });

  it("rejects empty write bodies before they reach a controller", async () => {
    const login = await request(app.getHttpServer())
      .post("/api/auth/login")
      .send({ email: "admin@pos.com", password: "password123" });
    const token = login.body.accessToken as string;

    const emptyCreate = await request(app.getHttpServer())
      .post("/api/branches")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(emptyCreate.status).toBe(400);
    expect(emptyCreate.body.message).toContain("request body");

    const optionalBody = await request(app.getHttpServer())
      .post("/api/users/attendance/clock-in")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(optionalBody.status).not.toBe(400);
  });
});
