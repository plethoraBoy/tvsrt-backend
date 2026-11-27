import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

const identifier = z.string().trim().min(1).max(128);
const decimalInput = z.union([z.string().trim().min(1), z.number().finite()]);
const optionalNote = z.string().trim().max(500).nullish();

export const createIngredientBatchSchema = z
  .object({
    branchId: identifier,
    ingredientId: identifier,
    batchCode: z.string().trim().min(1).max(64),
    expiryDate: z.string(),
    quantity: decimalInput,
    supplierId: identifier.nullish(),
    purchaseOrderId: identifier.nullish(),
    purchaseOrderItemId: identifier.nullish(),
    unitCost: decimalInput.nullish(),
    receivedAt: z.string().datetime().nullish(),
    notes: optionalNote,
  })
  .strict();

export const recordBatchUsageSchema = z
  .object({
    quantity: decimalInput,
    usageType: z.enum(["USAGE", "WASTAGE", "SPOILAGE"]).default("USAGE"),
    reason: optionalNote,
    userId: identifier.nullish(),
  })
  .strict();

export type CreateIngredientBatchInput = z.infer<typeof createIngredientBatchSchema>;
export type RecordBatchUsageInput = z.infer<typeof recordBatchUsageSchema>;

function validationMessage(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".")} ${issue.message}`.trim())
    .join(", ");
}

export function parseCreateBatchBody(value: unknown): CreateIngredientBatchInput {
  const result = createIngredientBatchSchema.safeParse(value);
  if (!result.success) throw new BadRequestException(validationMessage(result.error));
  return result.data;
}

export function parseRecordUsageBody(value: unknown): RecordBatchUsageInput {
  const result = recordBatchUsageSchema.safeParse(value);
  if (!result.success) throw new BadRequestException(validationMessage(result.error));
  return result.data;
}

export function parseBooleanQuery(value: boolean | string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new BadRequestException("Query flag must be true or false");
}

export function parseExpiryDays(value: number | string | undefined): number {
  if (value === undefined) return 7;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 365) {
    throw new BadRequestException("Expiry window must be an integer from 1 to 365 days");
  }
  return parsed;
}
