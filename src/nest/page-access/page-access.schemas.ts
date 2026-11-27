import { z } from "zod";
import { PAGE_ACCESS_EFFECTS, PAGE_ACCESS_SUBJECT_TYPES } from "../common/page-access";

const subjectSchema = z.object({
  subjectType: z.enum(PAGE_ACCESS_SUBJECT_TYPES),
  subjectId: z.string().min(1),
});

export const pageAccessUpsertSchema = z.object({
  entries: z
    .array(
      subjectSchema.extend({
        pageKey: z.string().min(1),
        permissionKey: z.string().min(1),
        effect: z.enum(PAGE_ACCESS_EFFECTS),
      }),
    )
    .min(1)
    .max(200),
});
export type PageAccessUpsertBody = z.infer<typeof pageAccessUpsertSchema>;

export const pageAccessResetSchema = subjectSchema.extend({
  pageKey: z.string().min(1).optional(),
});
export type PageAccessResetBody = z.infer<typeof pageAccessResetSchema>;

export const pageAccessCopySchema = z.object({
  from: subjectSchema,
  to: subjectSchema,
  pageKey: z.string().min(1).optional(),
});
export type PageAccessCopyBody = z.infer<typeof pageAccessCopySchema>;
