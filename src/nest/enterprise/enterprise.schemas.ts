import { z } from "zod";
import type { EnterpriseDescriptor, EnterpriseFieldDescriptor } from "./enterprise.registry";

export const ENTERPRISE_STATUSES = [
  "ACTIVE",
  "PENDING",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "ARCHIVED",
] as const;

const identifier = z.string().trim().min(1).max(160);
const longText = z.string().trim().max(2000);
const isoLike = z.string().trim().refine(
  (value) => /^\d{4}-\d{2}-\d{2}(?:[T ][0-9:.+-]+Z?)?$/.test(value) && !Number.isNaN(Date.parse(value)),
  "must be an ISO date or datetime",
);

function isJsonValue(value: unknown): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).every(isJsonValue);
  }
  return false;
}

/** JSON payloads are allowlisted to serialisable data; no Dates or class instances. */
export const enterpriseJsonPayloadSchema = z
  .record(z.string(), z.unknown())
  .refine(isJsonValue, "payload must contain JSON-serialisable values");

const CSS_COLOR =
  /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|(?:rgb|rgba|hsl|hsla|color-mix|oklch|oklab)\([^)]+\)|var\(--[A-Za-z0-9-]+\)|transparent|currentColor|inherit|initial|unset)$/i;

function isColorKey(key: string): boolean {
  return /(?:color|background|foreground|border|accent|primary|secondary|surface|text|ring|shadow)/i.test(key);
}

function isCssColor(value: string): boolean {
  return CSS_COLOR.test(value.trim());
}

const themeTokenMap = z.record(z.string(), z.string().trim().max(200)).superRefine((tokens, ctx) => {
  for (const [key, value] of Object.entries(tokens)) {
    if (isColorKey(key) && !isCssColor(value)) {
      ctx.addIssue({ code: "custom", path: [key], message: "must be a CSS color or var() token" });
    }
  }
});

/**
 * Theme Designer profiles.
 *
 * Two payload generations are accepted and persisted verbatim:
 *  - legacy `{ version?: string, global?, components? }` token maps (the CSS
 *    color checks below still apply);
 *  - the current web payload `{ schema, version: number, config, library }`,
 *    where `config`/`library` are the full builder state and saved-theme
 *    library. Unknown keys are preserved (`looseObject`) so a newer client's
 *    extra metadata is never silently discarded by the server.
 */
export const themeProfilePayloadSchema = z
  .looseObject({
    schema: z.string().trim().max(80).optional(),
    version: z.union([z.number().int().nonnegative(), z.string().trim().max(40)]).optional(),
    global: themeTokenMap.optional(),
    components: z.record(z.string(), themeTokenMap).optional(),
    config: z.record(z.string(), z.unknown()).optional(),
    library: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((payload) => isJsonValue(payload), "payload must contain JSON-serialisable values");

export const enterpriseListQuerySchema = z.object({
  branchId: identifier.optional(),
  status: z.enum(ENTERPRISE_STATUSES).optional(),
  search: z.string().trim().max(120).optional(),
  from: isoLike.optional(),
  to: isoLike.optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const enterpriseReportQuerySchema = z.object({
  branchId: identifier.optional(),
  from: isoLike.optional(),
  to: isoLike.optional(),
  category: z.string().trim().max(120).optional(),
});

export const enterpriseRestoreSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  // Accepts a harmless marker so clients can satisfy the global empty-body
  // guard; the marker is stripped and never persisted.
  restore: z.boolean().optional(),
});

export type EnterpriseListQuery = z.infer<typeof enterpriseListQuerySchema>;
export type EnterpriseReportQuery = z.infer<typeof enterpriseReportQuerySchema>;
export type EnterpriseRecordInput = Record<string, unknown>;

function schemaForField(field: EnterpriseFieldDescriptor, key: string): z.ZodTypeAny {
  switch (field.type) {
    case "number":
    case "currency":
      return z.coerce.number().finite();
    case "boolean":
      return z.boolean();
    case "json":
      return key === "themeProfiles" ? themeProfilePayloadSchema : enterpriseJsonPayloadSchema;
    case "date":
    case "datetime":
      return isoLike;
    case "select":
      return field.options?.length
        ? z.enum(field.options as [string, ...string[]])
        : z.string().trim().max(160);
    default:
      return longText;
  }
}

const RESERVED_FIELDS = new Set(["name", "status", "branchId", "reason", "payload"]);

/** Build an allowlist from the backend descriptor; every unknown key is stripped. */
export function enterpriseCreateSchemaFor(descriptor: EnterpriseDescriptor) {
  const shape: Record<string, z.ZodTypeAny> = {
    name: z.string().trim().min(1).max(200),
    status: z.enum(ENTERPRISE_STATUSES).optional(),
    // Branch is resolved from the JWT for branch-bound users; admins may target
    // a branch explicitly. It is never taken from an untrusted field value.
    branchId: identifier.optional(),
    reason: z.string().trim().max(500).optional(),
    payload: descriptor.key === "themeProfiles" ? themeProfilePayloadSchema.optional() : enterpriseJsonPayloadSchema.optional(),
  };
  for (const field of descriptor.fields) {
    if (RESERVED_FIELDS.has(field.name)) continue;
    const fieldSchema = schemaForField(field, descriptor.key);
    shape[field.name] = field.required ? fieldSchema : fieldSchema.optional();
  }
  return z.object(shape);
}

export function enterpriseUpdateSchemaFor(descriptor: EnterpriseDescriptor) {
  return enterpriseCreateSchemaFor(descriptor).partial().refine(
    (value) => Object.keys(value).length > 0,
    "at least one field is required",
  );
}
