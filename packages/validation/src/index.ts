import { z } from "zod";
import { APPEARANCE_MODES, LOCALES } from "@restaurant-pos/configuration";

const id = z.string().min(1, "validation.id.required");
const moneyMinor = z.number().int("validation.money.integer").min(0, "validation.money.negative");
const rate = z.number().min(0, "validation.rate.negative").max(100, "validation.rate.tooHigh");
const positiveQuantity = z.number().int("validation.quantity.integer").positive("validation.quantity.positive");

export const loginSchema = z
  .object({
    identifier: z.string().trim().toLowerCase().min(1, "validation.identifier.required").optional(),
    // Accepted for backwards compatibility with email-only clients.
    email: z.string().trim().toLowerCase().email("validation.email.invalid").optional(),
    password: z.string().min(8, "validation.password.min")
  })
  .superRefine((value, context) => {
    if (!value.identifier && !value.email) {
      context.addIssue({
        code: "custom",
        path: ["identifier"],
        message: "validation.identifier.required"
      });
    }
  });

export const requestPasswordResetSchema = z.object({
  email: z.string().trim().toLowerCase().email("validation.email.invalid")
});

export const confirmPasswordResetSchema = z.object({
  email: z.string().trim().toLowerCase().email("validation.email.invalid"),
  otp: z.string().trim().regex(/^\d{6}$/, "validation.otp.invalid"),
  newPassword: z.string().min(8, "validation.password.min")
});

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,30}$/, "validation.username.invalid");

/** Mobile kiosk login: identify a staff member by id or username, then a 4-8 digit PIN. */
export const pinLoginSchema = z
  .object({
    userId: z.string().min(1, "validation.id.required").optional(),
    username: usernameSchema.optional(),
    pin: z.string().regex(/^\d{4,8}$/, "validation.pin.invalid")
  })
  .superRefine((value, context) => {
    if (!value.userId && !value.username) {
      context.addIssue({
        code: "custom",
        path: ["userId"],
        message: "validation.pinLogin.identifierRequired"
      });
    }
  });

export const refreshSchema = z.object({
  refreshToken: z.string().min(20, "validation.refreshToken.invalid")
});

export const taxRuleSchema = z.object({
  cgstRate: rate,
  sgstRate: rate,
  igstRate: rate,
  mode: z.enum(["EXCLUSIVE", "INCLUSIVE"]),
  interState: z.boolean()
});

export const orderItemInputSchema = z.object({
  menuItemId: id,
  variantId: id.optional(),
  addonIds: z.array(id).default([]),
  quantity: positiveQuantity,
  unitPriceMinor: moneyMinor,
  addonTotalMinor: moneyMinor,
  discountMinor: moneyMinor.optional(),
  notes: z.string().max(1000, "validation.notes.tooLong").optional(),
  taxRule: taxRuleSchema
});

export const createOrderSchema = z.object({
  branchId: id,
  tableId: id.optional(),
  customerId: id.optional(),
  /** Mobile-generated UUID, also reused as the default idempotency key. */
  clientId: z.string().uuid("validation.clientId.invalid").optional(),
  type: z.enum(["DINE_IN", "TAKEAWAY", "PICKUP", "DELIVERY", "COUNTER", "ONLINE"]),
  items: z.array(orderItemInputSchema).min(1, "validation.order.itemsRequired"),
  orderDiscountMinor: moneyMinor.optional(),
  serviceChargeMinor: moneyMinor.optional(),
  deliveryChargeMinor: moneyMinor.optional(),
  notes: z.string().max(1000, "validation.notes.tooLong").optional(),
  idempotencyKey: z.string().uuid("validation.idempotency.invalid")
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(["PENDING", "ACCEPTED", "PREPARING", "READY", "SERVED", "COMPLETED", "CANCELLED"]),
  reason: z.string().max(500).optional()
});

export const recordPaymentSchema = z.object({
  orderId: id,
  method: z.enum(["CASH", "UPI", "QR", "CARD", "ONLINE", "BANK_TRANSFER"]),
  amountMinor: moneyMinor.refine((value) => value > 0, "validation.payment.amountRequired"),
  reference: z.string().max(120).optional(),
  idempotencyKey: z.string().uuid("validation.idempotency.invalid")
});

export const refundSchema = z.object({
  orderId: id,
  amountMinor: moneyMinor.refine((value) => value > 0, "validation.refund.amountRequired"),
  reason: z.string().min(3, "validation.refund.reasonRequired"),
  permission: z.literal("payments.refund")
});

export const menuItemSchema = z.object({
  categoryId: id,
  name: z.string().trim().min(1, "validation.name.required"),
  nameTa: z.string().trim().optional(),
  description: z.string().max(2000).optional(),
  priceMinor: moneyMinor,
  costMinor: moneyMinor,
  isVeg: z.boolean(),
  available: z.boolean(),
  taxRate: rate,
  station: z.enum(["MAIN", "GRILL", "BAKERY", "BEVERAGES", "DESSERTS"]),
  imageUrl: z.string().url("validation.image.invalid").optional()
});

export const tableStatusSchema = z.object({
  status: z.enum(["AVAILABLE", "OCCUPIED", "RESERVED", "CLEANING"]),
  orderId: id.optional()
});

export const stockAdjustmentSchema = z.object({
  branchId: id,
  ingredientId: id,
  type: z.enum(["RECEIPT", "WASTAGE", "ADJUSTMENT", "TRANSFER", "SALE", "REFUND_REVERSAL"]),
  quantity: z.number().refine((value) => value !== 0, "validation.stock.quantityNonZero"),
  reason: z.string().max(500).optional()
});

export const customerSchema = z.object({
  name: z.string().trim().min(1, "validation.name.required"),
  phone: z.string().regex(/^[0-9+\-() ]{7,20}$/, "validation.phone.invalid").optional(),
  email: z.string().email("validation.email.invalid").optional(),
  address: z.string().max(500).optional()
});

export const preferencesSchema = z.object({
  appearance: z.enum(APPEARANCE_MODES),
  locale: z.enum(LOCALES),
  branchId: id.optional()
});

export type LoginInput = z.infer<typeof loginSchema>;
export type PinLoginInput = z.infer<typeof pinLoginSchema>;
export type RequestPasswordResetInput = z.infer<typeof requestPasswordResetSchema>;
export type ConfirmPasswordResetInput = z.infer<typeof confirmPasswordResetSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type MenuItemInput = z.infer<typeof menuItemSchema>;

export function parseHex(hex: string): { r: number; g: number; b: number } | null {
  const normalized = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) return null;
  return {
    r: parseInt(normalized.slice(0, 2), 16),
    g: parseInt(normalized.slice(2, 4), 16),
    b: parseInt(normalized.slice(4, 6), 16)
  };
}

export function relativeLuminance(color: { r: number; g: number; b: number }): number {
  const sRGB = (channel: number) => {
    const linear = channel / 255;
    return linear <= 0.03928 ? linear / 12.92 : ((linear + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * sRGB(color.r) + 0.7152 * sRGB(color.g) + 0.0722 * sRGB(color.b);
}

export function contrastRatio(foreground: string, background: string): number | null {
  const fg = parseHex(foreground);
  const bg = parseHex(background);
  if (!fg || !bg) return null;
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export type WCAGLevel = "AA" | "AAA";

export function meetsWCAG(ratio: number, level: WCAGLevel, largeText = false): boolean {
  if (level === "AAA") return largeText ? ratio >= 4.5 : ratio >= 7;
  return largeText ? ratio >= 3 : ratio >= 4.5;
}
