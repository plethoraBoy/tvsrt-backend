import "reflect-metadata";
import { readFileSync } from "node:fs";
import { Prisma } from "@prisma/client";
import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { AuditService } from "../src/nest/audit/audit.service.js";
import { safeJsonStringify, safeLogMessage } from "../src/nest/common/sensitive-data.js";
import { errorHandler } from "../src/middleware/errorHandler.js";
import { themeConfigKey } from "../src/nest/settings/settings.service.js";

describe("E4 sensitive-data helpers", () => {
  it("redacts nested credentials, connection strings, JWTs and card numbers before serialization", () => {
    const source = {
      password: "hunter2",
      nested: {
        authorization: "Bearer abc.def.ghi",
        apiKey: "abcd1234",
        safe: "ok",
      },
      database: "postgres://user:pass@localhost/skyview",
      jwt: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature",
      card: "4111 1111 1111 1111",
    };

    const json = safeJsonStringify(source);
    expect(json).toBeTruthy();
    for (const secret of ["hunter2", "abc.def.ghi", "abcd1234", "user:pass", "eyJhbGciOi", "4111 1111"]) {
      expect(json).not.toContain(secret);
    }
    expect(JSON.parse(json!)).toMatchObject({
      password: "[REDACTED]",
      nested: { authorization: "[REDACTED]", apiKey: "[REDACTED]", safe: "ok" },
    });
  });

  it("produces a single redacted log line without a stack trace", () => {
    const error = new Error("login failed password=hunter2 token=abc123");
    error.stack = "Error: login failed password=hunter2\n  at secret (/app/auth.ts:1:1)";
    const message = safeLogMessage(error);
    expect(message).not.toContain("hunter2");
    expect(message).not.toContain("abc123");
    expect(message).not.toContain(" at ");
  });
});

describe("AuditService", () => {
  it("persists branch/transaction metadata and redacts secrets in all payloads", async () => {
    const create = vi.fn().mockResolvedValue({});
    const audit = new AuditService({ auditLog: { create } } as never);

    await audit.record(
      "LOGIN",
      "User",
      "user-1",
      {
        branchId: "branch-1",
        orderId: "order-1",
        password: "hunter2",
        note: "token=abc123",
      },
      { userId: "user-1", ip: "127.0.0.1" },
      {
        before: { password: "old-secret" },
        after: { password: "new-secret", amount: new Prisma.Decimal("10.50") },
      }
    );

    const data = create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      userId: "user-1",
      branchId: "branch-1",
      transactionRef: "order-1",
      entity: "User",
      entityId: "user-1",
      ip: "127.0.0.1",
    });
    for (const field of ["details", "before", "after"] as const) {
      expect(data[field]).toContain("[REDACTED]");
      expect(data[field]).not.toContain("hunter2");
      expect(data[field]).not.toContain("abc123");
      expect(data[field]).not.toContain("old-secret");
      expect(data[field]).not.toContain("new-secret");
    }
    expect(data.after).toContain("10.5");
    expect(JSON.stringify(data)).not.toContain("stack");
  });

  it("honors explicit context metadata over values embedded in details", async () => {
    const create = vi.fn().mockResolvedValue({});
    const audit = new AuditService({ auditLog: { create } } as never);
    await audit.record("PAYMENT", "Order", "order-2", { branchId: "ignored", orderId: "ignored" }, {
      branchId: "branch-2",
      transactionRef: "payment-2",
    });
    expect(create.mock.calls[0][0].data).toMatchObject({
      branchId: "branch-2",
      transactionRef: "payment-2",
    });
  });
});

describe("Express errorHandler", () => {
  it("returns the stable error envelope and never echoes raw error text or query credentials", () => {
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const request = {
      method: "POST",
      url: "/api/auth/login?token=abc123",
      originalUrl: "/api/auth/login?token=abc123",
    } as unknown as Request;
    const response = { status, headersSent: false } as unknown as Response;
    const next = vi.fn() as unknown as NextFunction;
    const logSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      errorHandler(new Error("password=hunter2 at postgres://user:pass@localhost/skyview"), request, response, next);
    } finally {
      logSpy.mockRestore();
    }

    expect(status).toHaveBeenCalledWith(500);
    const body = json.mock.calls[0][0] as Record<string, unknown>;
    expect(body).toMatchObject({
      statusCode: 500,
      code: "internal",
      error: "INTERNAL_SERVER_ERROR",
      path: "/api/auth/login?token=[REDACTED]",
    });
    expect(typeof body.timestamp).toBe("string");
    expect(JSON.stringify(body)).not.toContain("hunter2");
    expect(JSON.stringify(body)).not.toContain("user:pass");
    expect(JSON.stringify(logSpy.mock.calls)).not.toContain("hunter2");
    expect(JSON.stringify(logSpy.mock.calls)).not.toContain("abc123");
  });
});

describe("E4 schema governance", () => {
  it("exposes first-class audit metadata and enforced operational foreign keys", () => {
    const models = new Map(Prisma.dmmf.datamodel.models.map((model) => [model.name, model]));
    const fields = (name: string) => new Set(models.get(name)?.fields.map((field) => field.name) ?? []);

    for (const field of ["branchId", "transactionRef"]) expect(fields("AuditLog").has(field)).toBe(true);
    for (const field of ["createdAt", "updatedAt", "createdById", "updatedById"]) {
      expect(fields("Setting").has(field)).toBe(true);
    }
    for (const field of ["order", "user"]) expect(fields("Refund").has(field)).toBe(true);
    for (const field of ["branch", "user"]) expect(fields("StockAdjustment").has(field)).toBe(true);
    expect(fields("PurchaseOrder").has("branch")).toBe(true);
    expect(fields("Feedback").has("order")).toBe(true);
    expect(fields("LoyaltyTransaction").has("order")).toBe(true);
  });

  it("keeps the operational indexes used by duplicate detection and audit lookup", () => {
    const migration = readFileSync(
      new URL("../prisma/migrations/20261123120000_integrity_constraints/migration.sql", import.meta.url),
      "utf8"
    );
    for (const index of [
      "EnterpriseRecord_key_name_branchId_deletedAt_idx",
      "AuditLog_transactionRef_idx",
      "AuditLog_branchId_createdAt_idx",
    ]) {
      expect(migration).toContain(index);
    }
  });
});

describe("Agent 5 theme contract compatibility", () => {
  it("retains the four documented Setting namespaces", () => {
    expect(themeConfigKey({ scope: "global" })).toBe("theme:global");
    expect(themeConfigKey({ scope: "module", moduleId: "serviceOperations" })).toBe("theme:module:serviceOperations");
    expect(themeConfigKey({ scope: "page", pageKey: "posTerminal" })).toBe("theme:page:posTerminal");
    expect(themeConfigKey({ scope: "component", pageKey: "posTerminal", componentId: "button" })).toBe(
      "theme:component:posTerminal:button"
    );
  });
});
