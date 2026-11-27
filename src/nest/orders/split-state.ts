import { z } from "zod";

export const SPLIT_SETTING_PREFIX = "orders.splits.v1:";

export const splitSchema = z.object({
  id: z.string().min(1),
  label: z.string().nullable(),
  amountMinor: z.number().int().min(0),
  percentage: z.number().min(0).max(100).nullable(),
  settled: z.boolean(),
  method: z.string().nullable(),
  reference: z.string().nullable(),
  settledAt: z.string().nullable(),
});

export const splitPlanSchema = z.object({
  orderId: z.string().min(1),
  totalMinor: z.number().int().min(0),
  splits: z.array(splitSchema),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export type Split = z.infer<typeof splitSchema>;
export type SplitPlan = z.infer<typeof splitPlanSchema>;

export function splitSettingKey(orderId: string): string {
  return `${SPLIT_SETTING_PREFIX}${orderId}`;
}

export function parseSplitPlan(value: string | null | undefined): SplitPlan | null {
  if (!value) return null;
  try {
    const parsed = splitPlanSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function serializeSplitPlan(plan: SplitPlan): string {
  return JSON.stringify(plan);
}
