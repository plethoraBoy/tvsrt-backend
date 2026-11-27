import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

export const INTEGRATION_PROVIDERS = [
  "PAYMENT_GATEWAY",
  "WHATSAPP",
  "ONLINE_ORDERING",
  "DELIVERY_PLATFORM",
  "ACCOUNTING",
  "TAX",
  "EMAIL_SMS",
  "WEBHOOK",
] as const;

const identifier = z.string().trim().min(1).max(128);
const optionalText = z.string().trim().max(500).nullish();
const endpointSchema = z
  .string()
  .trim()
  .max(500)
  .refine((value) => {
    try {
      new URL(value);
      return true;
    } catch {
      return false;
    }
  }, "must be a valid URL");

/** `secretRef` is an environment variable NAME, never a credential value. */
const secretRefSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/, "must be an environment variable name such as WHATSAPP_ACCESS_TOKEN");

export const integrationConnectionCreateSchema = z.object({
  provider: z.enum(INTEGRATION_PROVIDERS),
  displayName: z.string().trim().min(1).max(120),
  enabled: z.boolean().default(true),
  endpoint: endpointSchema.nullish(),
  secretRef: secretRefSchema.nullish(),
  branchId: identifier.optional(),
});

export const integrationConnectionUpdateSchema = integrationConnectionCreateSchema.partial();

export const integrationLogQuerySchema = z.object({
  branchId: identifier.optional(),
  provider: z.enum(INTEGRATION_PROVIDERS).optional(),
  status: z.string().trim().min(1).max(64).optional(),
  limit: z.coerce.number().int().positive().max(200).default(50),
});

/**
 * Unknown fields are stripped by the Zod allowlist, but fields that can carry
 * credential material are rejected outright so a caller can never believe a
 * secret was persisted. Only `secretRef` (the variable name) is permitted.
 */
const SECRET_VALUE_KEY = /secret|private.?key|api.?key|access.?token|password|credential/i;

export function assertNoSecretValues(body: unknown): void {
  if (!body || typeof body !== "object" || Array.isArray(body)) return;
  for (const key of Object.keys(body as Record<string, unknown>)) {
    if (key === "secretRef") continue;
    if (SECRET_VALUE_KEY.test(key)) {
      throw new BadRequestException("Credential values are not accepted; use secretRef with an environment variable name");
    }
  }
}

export type IntegrationConnectionInput = z.infer<typeof integrationConnectionCreateSchema>;
export type IntegrationConnectionPatch = z.infer<typeof integrationConnectionUpdateSchema>;
export type IntegrationLogQuery = z.infer<typeof integrationLogQuerySchema>;
