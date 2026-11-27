import { describe, it, expect } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";

describe("Health", () => {
  it("GET /health", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });
});

describe("Auth", () => {
  it("login with admin", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: "admin@pos.com", password: "password123" });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user).not.toHaveProperty("passwordHash");
  });

  it("does not leak passwordHash from /me", async () => {
    const login = await request(app).post("/api/auth/login").send({ email: "admin@pos.com", password: "password123" });
    const me = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${login.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user).not.toHaveProperty("passwordHash");
    expect(me.body.user).not.toHaveProperty("roleId");
  });
  it("rejects bad password", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: "admin@pos.com", password: "wrong-password" });
    expect(res.status).toBe(401);
    expect(res.body.message).toBe("The email or password is incorrect.");
  });

  it("rejects a malformed password before credential lookup", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: "admin@pos.com", password: "wrong" });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("The email or password is incorrect.");
  });
});

describe("Express refund idempotency", () => {
  it("replays the same HTTP refund without creating another record", async () => {
    const login = await request(app).post("/api/auth/login").send({ email: "admin@pos.com", password: "password123" });
    const token = login.body.accessToken as string;
    const branches = await request(app).get("/api/branches").set("Authorization", `Bearer ${token}`);
    const menu = await request(app).get("/api/menu-items").set("Authorization", `Bearer ${token}`);
    const order = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ branchId: branches.body[0].id, type: "COUNTER", items: [{ menuItemId: menu.body[0].id, quantity: 1 }] });
    expect(order.status).toBe(201);

    const payment = await request(app)
      .post("/api/payments")
      .set("Authorization", `Bearer ${token}`)
      .send({ orderId: order.body.id, method: "CASH", amount: String(order.body.total) });
    expect(payment.status).toBe(201);

    const payload = { orderId: order.body.id, amount: String(order.body.total), reason: "Express idempotent refund" };
    const first = await request(app)
      .post("/api/payments/refund")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "express-http-refund-key-1")
      .send(payload);
    const replay = await request(app)
      .post("/api/payments/refund")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "express-http-refund-key-1")
      .send(payload);

    expect(first.status).toBe(201);
    expect(replay.status).toBe(201);
    expect(replay.headers["idempotent-replayed"]).toBe("true");
    expect(replay.body.id).toBe(first.body.id);
    expect(await prisma.refund.count({ where: { orderId: order.body.id } })).toBe(1);
  });
});

describe("Express payment integrity", () => {
  it("does not complete on a part payment and caps refunds at the paid amount", async () => {
    const login = await request(app).post("/api/auth/login").send({ email: "admin@pos.com", password: "password123" });
    const token = login.body.accessToken as string;
    const branches = await request(app).get("/api/branches").set("Authorization", `Bearer ${token}`);
    const menu = await request(app).get("/api/menu-items").set("Authorization", `Bearer ${token}`);
    const order = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ branchId: branches.body[0].id, type: "COUNTER", items: [{ menuItemId: menu.body[0].id, quantity: 1 }] });
    expect(order.status).toBe(201);

    const half = String(Number(order.body.total) / 2);
    const payment = await request(app)
      .post("/api/payments")
      .set("Authorization", `Bearer ${token}`)
      .send({ orderId: order.body.id, method: "CASH", amount: half });
    expect(payment.status).toBe(201);

    const afterPayment = await prisma.order.findUniqueOrThrow({ where: { id: order.body.id } });
    expect(afterPayment.status).not.toBe("COMPLETED");

    const overRefund = await request(app)
      .post("/api/payments/refund")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "express-over-refund-key-1")
      .send({ orderId: order.body.id, amount: String(order.body.total), reason: "Over refund" });
    expect(overRefund.status).toBe(400);
    expect(await prisma.refund.count({ where: { orderId: order.body.id } })).toBe(0);
  });
});