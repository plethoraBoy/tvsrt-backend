import { createHash } from "node:crypto";
import { Router } from "express";
import { codeForStatus, resolveRequestLocale, translate, type LocaleRequest } from "../nest/common/i18n.js";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { socket } from "../lib/socket.js";
import { reverseOrderStock } from "../lib/stock.js";
import { D, str } from "../nest/common/money.js";
import { ensureInvoiceForOrder } from "../nest/common/invoice.js";
import { recomputeTableStatus } from "../lib/table-status.js";
import { assertBranchAccess } from "../nest/common/branch-scope.js";

const REFUND_SCOPE = "payments.refund";
const PAYMENT_SCOPE = "payments.record";
const PAYMENT_METHODS = new Set(["CASH", "UPI", "QR", "CARD", "ONLINE", "BANK_TRANSFER"]);

class IdempotencyError extends Error {
  constructor(
    public readonly status: number,
    public readonly key: string
  ) {
    super(key);
  }
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((entry) => stableStringify(entry)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`);
  return `{${entries.join(",")}}`;
}

function requestHash(payload: unknown): string {
  return createHash("sha256").update(stableStringify(payload)).digest("hex");
}

function jsonForStorage(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return entry;
    const candidate = entry as { toFixed?: unknown; toString?: unknown };
    if (typeof candidate.toFixed === "function" && typeof candidate.toString === "function") {
      return Number(String(candidate.toString()));
    }
    return entry;
  });
}

async function withIdempotency<T>(
  scope: string,
  key: string | undefined,
  payload: unknown,
  handler: () => Promise<T>
): Promise<{ value: T; replayed: boolean }> {
  if (!key) return { value: await handler(), replayed: false };

  const hash = requestHash(payload);
  const scopeKey = { scope, key };
  const where = { scope_key: scopeKey };
  const existing = await prisma.idempotencyKey.findUnique({ where });
  if (existing) {
    if (existing.requestHash !== hash) {
      throw new IdempotencyError(400, "api.errors.idempotencyPayloadMismatch");
    }
    if (existing.status !== "COMPLETED" || !existing.response) {
      throw new IdempotencyError(409, "api.errors.idempotencyInProgress");
    }
    return { value: JSON.parse(existing.response) as T, replayed: true };
  }

  try {
    await prisma.idempotencyKey.create({
      data: { scope, key, requestHash: hash, status: "PENDING" },
    });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
    if (code === "P2002") throw new IdempotencyError(409, "api.errors.idempotencyInProgress");
    throw error;
  }

  try {
    const value = await handler();
    await prisma.idempotencyKey.update({
      where,
      data: { status: "COMPLETED", response: jsonForStorage(value), resourceId: (value as { id?: unknown }).id ? String((value as { id: unknown }).id) : null },
    });
    return { value, replayed: false };
  } catch (error) {
    await prisma.idempotencyKey.deleteMany({ where: scopeKey });
    throw error;
  }
}

const router = Router();
router.use(requireAuth);

router.post("/", async (req: any, res) => {
  try {
    const { orderId, method, amount, reference } = req.body;
    const normalizedMethod = String(method ?? "").toUpperCase();
    if (!PAYMENT_METHODS.has(normalizedMethod)) {
      return res.status(400).json({ error: "Invalid payment method" });
    }
    const paymentAmount = D(amount ?? 0);
    if (!paymentAmount.isFinite() || paymentAmount.lte(0)) {
      return res.status(400).json({ error: "Payment amount must be positive" });
    }
    const keyValue = req.headers["idempotency-key"];
    const key = typeof keyValue === "string" ? keyValue : undefined;
    const owner = await prisma.order.findFirst({ where: { id: orderId, deletedAt: null }, select: { branchId: true } });
    if (!owner) return res.status(404).json({ error: "Order not found" });
    assertBranchAccess(req.user, owner.branchId);

    const result = await withIdempotency(
      PAYMENT_SCOPE,
      key,
      { orderId, method: normalizedMethod, amount: str(paymentAmount), reference },
      async () => {
        return prisma.$transaction(async (tx) => {
          // Lock the order before reading the ledger so two concurrent
          // payments cannot both spend the same outstanding balance.
          await tx.order.update({ where: { id: orderId }, data: { updatedAt: new Date() } });
          const order = await tx.order.findUnique({
            where: { id: orderId },
            include: { payments: true, invoice: true },
          });
          if (!order) throw new IdempotencyError(404, "api.errors.orderNotFound");
          if (order.status === "CANCELLED") throw new IdempotencyError(400, "api.errors.orderInvalid");

          const paidBefore = order.payments.reduce((sum, row) => sum.plus(row.amount), D(0));
          if (paymentAmount.gt(D(order.total).minus(paidBefore).plus("0.01"))) {
            throw new IdempotencyError(400, "api.errors.orderInvalid");
          }
          const created = await tx.payment.create({
            data: {
              orderId,
              method: normalizedMethod,
              amount: str(paymentAmount),
              reference: reference ?? null,
              status: "SUCCESS",
            },
          });
          const paid = paidBefore.plus(paymentAmount);
          if (paid.gte(D(order.total).minus("0.01"))) {
            await tx.order.update({ where: { id: orderId }, data: { status: "COMPLETED" } });
            await recomputeTableStatus(tx, order.tableId);
            if (!order.invoice) await ensureInvoiceForOrder(tx, orderId);
          }
          return { payment: created, branchId: order.branchId };
        });
      }
    );

    if (result.value.branchId) {
      const settled = await prisma.order.findUnique({ where: { id: orderId }, select: { status: true } });
      socket.io?.to(`branch:${result.value.branchId}`).emit("order:updated", { id: orderId, status: settled?.status });
    }
    if (result.replayed) res.setHeader("Idempotent-Replayed", "true");
    res.status(201).json(result.value.payment);
  } catch (error) {
    if (error instanceof IdempotencyError) {
      const locale = resolveRequestLocale(req as unknown as LocaleRequest);
      return res.status(error.status).json({ code: codeForStatus(error.status), error: translate(locale, error.key) });
    }
    throw error;
  }
});

router.get("/order/:orderId", async (req, res) => res.json(await prisma.payment.findMany({ where: { orderId: req.params.orderId } })));

router.post("/refund", async (req: any, res) => {
  try {
    const { orderId, amount, reason } = req.body;
    const keyValue = req.headers["idempotency-key"];
    const key = typeof keyValue === "string" ? keyValue : undefined;
    // The actor is derived from the authenticated request. A client-supplied
    // userId must never be allowed to attribute a refund to someone else.
    const actorId = req.user?.id ?? null;
    if (!D(amount ?? 0).isFinite() || D(amount ?? 0).lte(0)) {
      return res.status(400).json({ error: "Refund amount must be positive" });
    }
    const result = await withIdempotency(
      REFUND_SCOPE,
      key,
      { input: { orderId, amount, reason }, userId: actorId },
      async () => {
        const order = await prisma.order.findUnique({
          where: { id: orderId },
          include: {
            payments: true,
            items: { include: { menuItem: { include: { recipes: { include: { items: true } } } } } },
          },
        });
        if (!order) throw new IdempotencyError(404, "api.errors.orderNotFound");
        assertBranchAccess(req.user, order.branchId);

        const paid = order.payments.reduce((sum, payment) => sum.plus(payment.amount), D(0));
        const refundTotal = await prisma.refund.aggregate({
          where: { orderId },
          _sum: { amount: true },
        });
        const alreadyRefunded = D(refundTotal._sum.amount ?? 0);
        if (D(amount).gt(paid.minus(alreadyRefunded))) {
          throw new IdempotencyError(400, "api.errors.refundExceedsPaid");
        }

        return prisma.$transaction(async (tx) => {
          // Lock the order row so concurrent full refunds cannot both credit the same stock reversal.
          await tx.order.update({ where: { id: orderId }, data: { updatedAt: new Date() } });
          const created = await tx.refund.create({ data: { orderId, amount, reason, userId: actorId } });
          if (alreadyRefunded.plus(D(amount)).gte(D(order.total).minus("0.01"))) {
            await reverseOrderStock(tx, order, actorId ?? undefined);
          }
          return created;
        });
      }
    );

    if (result.replayed) res.setHeader("Idempotent-Replayed", "true");
    return res.status(201).json(result.value);
  } catch (error) {
    if (error instanceof IdempotencyError) {
      const locale = resolveRequestLocale(req as unknown as LocaleRequest);
      return res
        .status(error.status)
        .json({ code: codeForStatus(error.status), error: translate(locale, error.key) });
    }
    throw error;
  }
});

// tax configs
router.get("/tax-configs", async (_req, res) => res.json(await prisma.taxConfig.findMany()));
router.post("/tax-configs", async (req, res) => res.status(201).json(await prisma.taxConfig.create({ data: req.body })));
router.put("/tax-configs/:id", async (req, res) => res.json(await prisma.taxConfig.update({ where: { id: req.params.id }, data: req.body })));

// discounts
router.get("/discounts", async (_req, res) => res.json(await prisma.discount.findMany()));
router.post("/discounts", async (req, res) => res.status(201).json(await prisma.discount.create({ data: req.body })));

export default router;