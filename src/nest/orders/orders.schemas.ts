import { z } from "zod";

const id = z.string().trim().min(1);

export const tableIdsQuerySchema = z.array(id);

export const linkTableSchema = z.object({
  tableId: id,
});

export const unlinkTableSchema = z.object({}).passthrough();

export const splitModeSchema = z.enum(["EQUAL", "PERCENTAGE", "CUSTOM"]);

export const splitInputSchema = z.object({
  label: z.string().trim().max(80).optional(),
  percentage: z.number().min(0).max(100).optional(),
  amountMinor: z.number().int().min(0).optional(),
});

export const createSplitsSchema = z
  .object({
    mode: splitModeSchema,
    splits: z.array(splitInputSchema).min(2).max(20),
  })
  .superRefine((value, context) => {
    if (value.mode === "PERCENTAGE" && value.splits.every((split) => (split.percentage ?? 0) <= 0)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "At least one percentage must be greater than zero",
        path: ["splits"],
      });
    }
    if (value.mode === "CUSTOM" && value.splits.some((split) => split.amountMinor === undefined)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Every custom split requires amountMinor",
        path: ["splits"],
      });
    }
  });

export const settleSplitSchema = z.object({
  method: z.enum(["CASH", "UPI", "QR", "CARD", "ONLINE", "BANK_TRANSFER"]),
  reference: z.string().trim().max(120).optional(),
});

export type LinkTableInput = z.infer<typeof linkTableSchema>;
export type CreateSplitsInput = z.infer<typeof createSplitsSchema>;
export type SettleSplitInput = z.infer<typeof settleSplitSchema>;
export type SplitMode = z.infer<typeof splitModeSchema>;
