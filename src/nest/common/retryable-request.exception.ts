import { ConflictException } from "@nestjs/common";

const RETRYABLE_REQUEST = Symbol("retryableRequest");

/**
 * A handler failure raised before it commits any writes. Idempotency keys for
 * these failures can be released so the client can retry with the same key.
 */
export class RetryableRequestException extends ConflictException {
  readonly [RETRYABLE_REQUEST] = true;
}

export function isRetryableRequestError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && (error as Record<symbol, unknown>)[RETRYABLE_REQUEST]);
}
