import { z, type RefinementCtx } from "zod";

/**
 * Allowlists for the write routes that previously passed raw bodies to Prisma.
 * Unknown properties are intentionally stripped rather than rejected so older
 * clients that send harmless extra fields keep working, while mass-assignment
 * attempts (id, createdAt, deletedAt, actor fields, and so on) are discarded.
 */
const decimalLike = z.union([
  z.number().finite(),
  z.string().trim().min(1).regex(/^-?\d+(?:\.\d+)?$/, "must be a decimal number"),
]);
const nonNegativeDecimal = decimalLike.refine((value) => Number(value) >= 0, "must not be negative");
const identifier = z.string().trim().min(1).max(128);
const optionalText = z.string().trim().max(500).nullish();
const isoDate = z.string().datetime();

export const userCreateSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8),
  roleId: identifier,
  username: identifier.optional(),
  branchId: identifier.nullable().optional(),
  phone: optionalText,
  avatarUrl: z.string().trim().max(500).nullish(),
  active: z.boolean().optional(),
  monthlySalary: nonNegativeDecimal.optional(),
});

export const userUpdateSchema = userCreateSchema
  .partial()
  .omit({ password: true })
  .extend({ password: z.string().min(8).optional() });

export const shiftCreateSchema = z.object({
  userId: identifier.optional(),
  branchId: identifier.optional(),
  startTime: isoDate.optional(),
  endTime: isoDate.nullable().optional(),
  openingCash: nonNegativeDecimal.optional(),
  closingCash: nonNegativeDecimal.nullable().optional(),
  status: z.string().trim().min(1).max(32).optional(),
});

export const shiftUpdateSchema = shiftCreateSchema.partial();

export const clockInSchema = z.object({
  userId: identifier.optional(),
  clockIn: isoDate.optional(),
});

export const ingredientCreateSchema = z.object({
  name: z.string().trim().min(1),
  nameTa: optionalText,
  unit: z.string().trim().min(1),
  minStock: nonNegativeDecimal.optional(),
  costPerUnit: nonNegativeDecimal.optional(),
  reorderPoint: nonNegativeDecimal.optional(),
  leadTimeDays: z.number().int().nonnegative().optional(),
});

export const ingredientUpdateSchema = ingredientCreateSchema.partial();

export const supplierCreateSchema = z.object({
  name: z.string().trim().min(1),
  contact: optionalText,
  email: z.string().trim().email().nullish(),
  phone: optionalText,
  address: optionalText,
  leadTimeDays: z.number().int().nonnegative().optional(),
});

export const purchaseOrderCreateSchema = z.object({
  supplierId: identifier,
  branchId: identifier.optional(),
  status: z.string().trim().min(1).max(32).optional(),
  total: nonNegativeDecimal.optional(),
  items: z
    .array(
      z.object({
        ingredientId: identifier,
        quantity: decimalLike,
        unitCost: decimalLike,
        receivedQty: nonNegativeDecimal.optional(),
      })
    )
    .min(1),
});

export const inventoryAdjustSchema = z.object({
  branchId: identifier.optional(),
  ingredientId: identifier,
  quantity: decimalLike,
  type: z.string().trim().min(1).max(32),
  reason: optionalText,
});

export const inventorySetSchema = z.object({
  branchId: identifier.optional(),
  ingredientId: identifier,
  quantity: nonNegativeDecimal,
});

export const customerCreateSchema = z.object({
  name: z.string().trim().min(1),
  phone: optionalText,
  email: z.string().trim().email().nullish(),
  address: optionalText,
  birthday: isoDate.nullable().optional(),
  loyaltyPoints: nonNegativeDecimal.optional(),
});

export const customerUpdateSchema = customerCreateSchema.partial();

export const loyaltySchema = z.object({
  points: decimalLike,
  type: z.enum(["EARN", "REDEEM"]),
  orderId: identifier.optional(),
});

export const feedbackSchema = z.object({
  customerId: identifier.optional(),
  orderId: identifier.optional(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(1).max(1000),
});

export const branchCreateSchema = z.object({
  restaurantId: identifier,
  name: z.string().trim().min(1),
  code: z.string().trim().min(1).max(64),
  address: optionalText,
  phone: optionalText,
});

export const branchUpdateSchema = branchCreateSchema.partial();

export const settingUpsertSchema = z.object({
  value: z.unknown().optional(),
});

/* -------------------------------------------------------------------------- */
/* Scoped theme configuration (stored in the generic `Setting` table)          */
/* -------------------------------------------------------------------------- */

/** Stable scope names shared by the controller, service and web client. */
export const THEME_CONFIG_SCOPES = ["global", "module", "page", "component"] as const;
export type ThemeConfigScopeName = (typeof THEME_CONFIG_SCOPES)[number];

/**
 * Scope identifiers are catalog/registry keys (`serviceOperations`,
 * `posTerminal`, `button`, ...). They must be safe to embed in a Setting key.
 */
const themeScopeId = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[A-Za-z0-9_.:-]+$/, "must contain only letters, digits, _, ., : or -");

type ThemeScopeDraft = {
  scope: ThemeConfigScopeName;
  moduleId?: string;
  pageKey?: string;
  componentId?: string;
};

/** `page` needs a page key; `component` additionally needs a component id. */
function refineThemeScope(value: ThemeScopeDraft, ctx: RefinementCtx): void {
  if (value.scope !== "global" && value.scope !== "module" && !value.pageKey) {
    ctx.addIssue({ code: "custom", path: ["pageKey"], message: "pageKey is required for this scope" });
  }
  if (value.scope === "module" && !value.moduleId) {
    ctx.addIssue({ code: "custom", path: ["moduleId"], message: "moduleId is required for module scope" });
  }
  if (value.scope === "component" && !value.componentId) {
    ctx.addIssue({
      code: "custom",
      path: ["componentId"],
      message: "componentId is required for component scope",
    });
  }
}

const themeConfigScopeFields = {
  scope: z.enum(THEME_CONFIG_SCOPES),
  moduleId: themeScopeId.optional(),
  pageKey: themeScopeId.optional(),
  componentId: themeScopeId.optional(),
};

/** Query/selector for the scoped theme-config read and reset routes. */
export const themeConfigSelectorSchema = z.object(themeConfigScopeFields).superRefine(refineThemeScope);

/** Body for `PUT /settings/theme-config`. `value` is a partial config patch. */
export const themeConfigWriteSchema = z
  .object({
    ...themeConfigScopeFields,
    value: z
      .record(z.string(), z.unknown())
      .refine((value) => Object.keys(value).length > 0, "value must not be empty"),
    /** Optimistic-concurrency marker; omit to overwrite unconditionally. */
    expectedVersion: z.number().int().nonnegative().optional(),
  })
  .superRefine(refineThemeScope);

export type ThemeConfigWriteInput = z.infer<typeof themeConfigWriteSchema>;

export const taxConfigCreateSchema = z.object({
  name: z.string().trim().min(1),
  cgst: nonNegativeDecimal.optional(),
  sgst: nonNegativeDecimal.optional(),
  igst: nonNegativeDecimal.optional(),
  serviceCharge: nonNegativeDecimal.optional(),
  active: z.boolean().optional(),
});

export const taxConfigUpdateSchema = taxConfigCreateSchema.partial();

export const discountCreateSchema = z.object({
  name: z.string().trim().min(1),
  type: z.enum(["PERCENT", "FIXED"]),
  value: nonNegativeDecimal,
  active: z.boolean().optional(),
});

export const recordPaymentSchema = z.object({
  orderId: identifier,
  method: z.string().trim().min(1),
  amount: decimalLike.optional(),
  amountMinor: z.number().int().nonnegative().optional(),
  // Accept the legacy null value but normalize it so the service input type
  // stays `string | undefined`.
  reference: optionalText.transform((value) => value ?? undefined),
});

export const refundRequestSchema = z.object({
  orderId: identifier,
  amount: decimalLike,
  reason: z.string().trim().min(1).max(500),
});
