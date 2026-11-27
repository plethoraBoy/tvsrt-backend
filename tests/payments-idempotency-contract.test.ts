import "reflect-metadata";
import { BadRequestException } from "@nestjs/common";
import { randomUUID } from "crypto";
import { describe, expect, it } from "vitest";
import { PaymentsController } from "../src/nest/payments/payments.controller.js";

const paymentBody = { orderId: "order-1", method: "CASH", amount: "10" };
const refundBody = { orderId: "order-1", amount: "10", reason: "Test refund" };

function setup() {
  const calls: Array<{ method: "record" | "refund"; key: string | undefined }> = [];
  const payments = {
    assertOrderAccess: async () => undefined,
    record: async (_input: unknown, key: string | undefined) => {
      calls.push({ method: "record", key });
      return { id: "payment-1" };
    },
    refund: async (_input: unknown, _user: unknown, key: string | undefined) => {
      calls.push({ method: "refund", key });
      return { id: "refund-1" };
    },
  };
  return { controller: new PaymentsController(payments as any), calls };
}

function requestWith(headers: Record<string, unknown>) {
  return { ip: "127.0.0.1", headers } as any;
}

describe("payments Idempotency-Key contract", () => {
  it("rejects payments with a missing or non-UUID Idempotency-Key", async () => {
    const { controller, calls } = setup();
    await expect(controller.record(paymentBody, {} as any, requestWith({}))).rejects.toBeInstanceOf(
      BadRequestException
    );
    await expect(
      controller.record(paymentBody, {} as any, requestWith({ "idempotency-key": "not-a-uuid" }))
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.record(paymentBody, {} as any, requestWith({ "idempotency-key": ["not-a-uuid"] }))
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(calls).toHaveLength(0);
  });

  it("passes a valid UUID key through unchanged for repeated payments", async () => {
    const { controller, calls } = setup();
    const key = randomUUID();
    const request = requestWith({ "idempotency-key": key });

    const first = await controller.record(paymentBody, {} as any, request);
    const replay = await controller.record(paymentBody, {} as any, request);

    expect(first).toEqual({ id: "payment-1" });
    expect(replay).toEqual({ id: "payment-1" });
    expect(calls).toEqual([
      { method: "record", key },
      { method: "record", key },
    ]);
  });

  it("rejects refunds with a missing or non-UUID Idempotency-Key", async () => {
    const { controller, calls } = setup();
    await expect(controller.refund(refundBody, {} as any)).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.refund(refundBody, {} as any, "not-a-uuid")).rejects.toBeInstanceOf(BadRequestException);
    expect(calls).toHaveLength(0);
  });

  it("passes a valid UUID refund key through unchanged", async () => {
    const { controller, calls } = setup();
    const key = randomUUID();
    await expect(controller.refund(refundBody, {} as any, key)).resolves.toEqual({ id: "refund-1" });
    expect(calls).toEqual([{ method: "refund", key }]);
  });
});
