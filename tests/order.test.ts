import { describe, it, expect } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";

describe("Order flow", () => {
  it("creates an order", async () => {
    const login = await request(app).post("/api/auth/login").send({ email: "cashier@pos.com", password: "password123" });
    const token = login.body.accessToken;
    const branchRes = await request(app).get("/api/branches").set("Authorization", `Bearer ${token}`);
    const branchId = branchRes.body[0].id;
    const menuRes = await request(app).get("/api/menu-items").set("Authorization", `Bearer ${token}`);
    const menuItemId = menuRes.body[0].id;
    const res = await request(app).post("/api/orders").set("Authorization", `Bearer ${token}`).send({
      branchId, type: "COUNTER", items: [{ menuItemId, quantity: 1 }]
    });
    expect(res.status).toBe(201);
    expect(res.body.orderNumber).toBeTruthy();
    expect(res.body.total).toBeGreaterThan(0);
  });
});