import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

const identifier = z.string().trim().min(1).max(128);
const decimalInput = z.union([z.string().trim().min(1), z.number().finite()]);
const signedDecimal = z.union([z.string().trim().regex(/^-?\d+(?:\.\d+)?$/), z.number().finite()]);
const note = z.string().trim().max(500);

export const STOCK_ADJUSTMENT_TYPES = [
  "OPENING_STOCK",
  "RECEIPT",
  "ADJUSTMENT",
  "SALE_DEDUCTION",
  "CUSTOMER_RETURN",
  "SUPPLIER_RETURN",
  "TRANSFER_IN",
  "TRANSFER_OUT",
  "RESERVATION",
  "RELEASE",
  "REVERSAL",
  "WASTAGE",
  "SPOILAGE",
  "RECONCILIATION",
  "DAMAGE",
] as const;

export const adjustStockSchema = z.object({
  branchId: identifier.optional(),
  ingredientId: identifier,
  quantity: signedDecimal,
  type: z.enum(STOCK_ADJUSTMENT_TYPES),
  reason: note.optional(),
  // Legacy callers omitted sourceRef; the service derives a reference when it
  // is absent. New callers should always supply one for replay-safe writes.
  sourceRef: identifier.optional(),
  // Internal service field. HTTP controllers always overwrite this with the
  // authenticated user id; callers cannot set the audit actor through an API.
  actorId: identifier.optional(),
  idempotencyKey: identifier.optional(),
});

export const setStockSchema = z.object({
  branchId: identifier,
  ingredientId: identifier,
  quantity: decimalInput,
  // Legacy callers omitted these; the service derives safe audit values.
  reason: note.optional(),
  sourceRef: identifier.optional(),
  actorId: identifier.optional(),
  idempotencyKey: identifier.optional(),
});

export const stockLinesSchema = z
  .array(
    z.object({
      ingredientId: identifier,
      quantity: decimalInput,
    })
  )
  .min(1);

export const saleDeductionSchema = z.object({
  branchId: identifier,
  orderId: identifier,
  lines: stockLinesSchema,
  actorId: identifier.optional(),
  reason: note.optional(),
  idempotencyKey: identifier.optional(),
});

export const customerReturnSchema = z.object({
  branchId: identifier,
  orderId: identifier,
  lines: stockLinesSchema,
  actorId: identifier.optional(),
  reason: note.optional(),
  idempotencyKey: identifier.optional(),
});

export const transferStockSchema = z.object({
  branchId: identifier,
  destinationBranchId: identifier,
  ingredientId: identifier,
  quantity: decimalInput,
  reason: note.min(1),
  sourceRef: identifier,
  actorId: identifier.optional(),
  idempotencyKey: identifier.optional(),
});

export const supplierReturnSchema = z.object({
  branchId: identifier,
  ingredientId: identifier,
  quantity: decimalInput,
  reason: note.min(1),
  sourceRef: identifier,
  purchaseOrderItemId: identifier.optional(),
  actorId: identifier.optional(),
  idempotencyKey: identifier.optional(),
});

export const reservationSchema = z.object({
  branchId: identifier,
  lines: stockLinesSchema,
  reason: note.min(1),
  sourceRef: identifier,
  actorId: identifier.optional(),
  idempotencyKey: identifier.optional(),
});

export const receivePurchaseOrderSchema = z.object({
  branchId: identifier,
  purchaseOrderId: identifier,
  sourceRef: identifier,
  reason: note.optional(),
  actorId: identifier.optional(),
  idempotencyKey: identifier.optional(),
  lines: z
    .array(
      z.object({
        purchaseOrderItemId: identifier,
        quantity: decimalInput,
        batchCode: z.string().trim().min(1).max(64).optional(),
        expiryDate: z.string().date().optional(),
      })
    )
    .min(1),
});

export const reconcileStockSchema = z.object({
  branchId: identifier,
  ingredientId: identifier,
  reason: note.min(1),
  sourceRef: identifier,
  actorId: identifier.optional(),
  idempotencyKey: identifier.optional(),
});

export const purchaseOrderCreateSchema = z.object({
  supplierId: identifier,
  branchId: identifier,
  status: z.enum(["DRAFT", "ORDERED"]).default("DRAFT"),
  taxRate: decimalInput.optional(),
  interState: z.boolean().optional(),
  reason: note.optional(),
  items: z
    .array(
      z.object({
        ingredientId: identifier,
        quantity: decimalInput,
        unitCost: decimalInput,
      })
    )
    .min(1),
});

export const purchaseOrderApproveSchema = z.object({
  branchId: identifier,
  sourceRef: identifier,
  reason: note.optional(),
  idempotencyKey: identifier.optional(),
});

export const supplierDocumentSchema = z.object({
  supplierId: identifier,
  reference: identifier,
  amount: decimalInput,
  purchaseOrderId: identifier.optional(),
  taxRate: decimalInput.optional(),
  interState: z.boolean().optional(),
  reason: note.optional(),
  idempotencyKey: identifier.optional(),
});

export const allowNegativeSchema = z.object({
  allowNegative: z.boolean(),
  reason: note.min(1),
});

export const movementQuerySchema = z.object({
  branchId: identifier.optional(),
  ingredientId: identifier.optional(),
  type: z.string().trim().max(32).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

function parse<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join(".") || label} ${issue.message}`.trim())
      .join(", ");
    throw new BadRequestException(detail || `${label} is invalid`);
  }
  return result.data;
}

export const parseAdjustStock = (value: unknown) => parse(adjustStockSchema, value, "adjust stock request");
export const parseSetStock = (value: unknown) => parse(setStockSchema, value, "set stock request");
export const parseSaleDeduction = (value: unknown) => parse(saleDeductionSchema, value, "sale deduction request");
export const parseCustomerReturn = (value: unknown) => parse(customerReturnSchema, value, "customer return request");
export const parseTransferStock = (value: unknown) => parse(transferStockSchema, value, "stock transfer request");
export const parseSupplierReturn = (value: unknown) => parse(supplierReturnSchema, value, "supplier return request");
export const parseReservation = (value: unknown) => parse(reservationSchema, value, "reservation request");
export const parseReceivePurchaseOrder = (value: unknown) =>
  parse(receivePurchaseOrderSchema, value, "goods receipt request");
export const parseReconcileStock = (value: unknown) => parse(reconcileStockSchema, value, "reconciliation request");
export const parsePurchaseOrderCreate = (value: unknown) => parse(purchaseOrderCreateSchema, value, "purchase order");
export const parsePurchaseOrderApprove = (value: unknown) =>
  parse(purchaseOrderApproveSchema, value, "purchase order approval");
export const parseSupplierDocument = (value: unknown) => parse(supplierDocumentSchema, value, "supplier document");
export const parseAllowNegative = (value: unknown) => parse(allowNegativeSchema, value, "inventory config");
export const parseMovementQuery = (value: unknown) => parse(movementQuerySchema, value, "movement query");
