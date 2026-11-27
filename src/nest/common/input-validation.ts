import { BadRequestException } from "@nestjs/common";
import { z, type ZodType } from "zod";

/** Parse untrusted controller bodies. Zod's default object mode strips unknown keys. */
export function parseBody<T>(schema: ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const message = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
      .join("; ");
    throw new BadRequestException(message);
  }
  return parsed.data;
}

const idempotencyKeySchema = z.string().uuid();

/** Payment and refund requests require a UUID Idempotency-Key header. */
export function parseIdempotencyKey(value: unknown): string {
  const parsed = idempotencyKeySchema.safeParse(value);
  if (!parsed.success) throw new BadRequestException("Idempotency-Key header must be a UUID");
  return parsed.data;
}
