import { describe, expect, it } from "vitest";
import { formatStructuredLog } from "../src/lib/structured-logger.js";
import { buildMutationAuditEvent } from "../src/nest/common/interceptors/mutation-audit.interceptor.js";

describe("structured logging", () => {
  it("emits single-line JSON with a timestamp and redacts credentials", () => {
    const line = formatStructuredLog({
      level: "error",
      message: 'login failed token=abc.def.ghi password="hunter2"',
      requestId: "req_123",
      statusCode: 401,
    });
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(typeof parsed.ts).toBe("string");
    expect(parsed.requestId).toBe("req_123");
    expect(parsed.statusCode).toBe(401);
    expect(line).not.toContain("hunter2");
    expect(line).not.toContain("abc.def.ghi");
    expect(line).not.toContain("\n");
  });

  it("serialises Error objects instead of emitting an empty object", () => {
    const line = formatStructuredLog({
      level: "error",
      message: "audit.write.failed",
      error: new Error("Foreign key constraint failed for token=abc.def.ghi"),
    });
    expect(line).toContain("Foreign key constraint failed");
    expect(line).not.toContain("abc.def.ghi");
  });
});

describe("mutation audit event", () => {
  it("records identifiers and body keys but never field values", () => {
    const event = buildMutationAuditEvent(
      {
        method: "POST",
        originalUrl: "/api/orders?debug=1",
        id: "req_1",
        user: { id: "user_1", branchId: "branch_1" },
        params: {},
        body: { id: "order_1", total: 500, password: "secret" },
        query: { debug: "1" },
      },
      201,
    );

    expect(event.action).toBe("post.orders");
    expect(event.entity).toBe("orders");
    expect(event.entityId).toBe("order_1");
    expect(event.context).toMatchObject({ userId: "user_1", branchId: "branch_1", transactionRef: "req_1" });
    expect(event.details.bodyKeys).toContain("total");
    expect(event.details.bodyKeys).not.toContain("password");
    expect(JSON.stringify(event.details)).not.toContain("500");
    expect(event.details.path).toBe("/api/orders");
  });

  it("marks failed mutations and captures sanitised error metadata", () => {
    const event = buildMutationAuditEvent(
      { method: "DELETE", url: "/api/menu-items/item_1", params: { id: "item_1" } },
      403,
      { name: "ForbiddenException", message: "missing permission token=abc" },
    );
    expect(event.action).toBe("delete.menuitems.failed");
    expect(event.details.statusCode).toBe(403);
    expect(JSON.stringify(event.details)).not.toContain("abc");
  });
});
