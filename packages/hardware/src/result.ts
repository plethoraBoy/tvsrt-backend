import type { DeviceKind } from "./types";

export type HardwareErrorCode =
  | "UNSUPPORTED"
  | "PERMISSION_DENIED"
  | "NOT_FOUND"
  | "NOT_CONNECTED"
  | "INVALID_ARGUMENT"
  | "TIMEOUT"
  | "TRANSPORT"
  | "CANCELLED"
  | "DISPOSED"
  | "UNKNOWN";

export const HARDWARE_ERROR_CODES: readonly HardwareErrorCode[] = [
  "UNSUPPORTED",
  "PERMISSION_DENIED",
  "NOT_FOUND",
  "NOT_CONNECTED",
  "INVALID_ARGUMENT",
  "TIMEOUT",
  "TRANSPORT",
  "CANCELLED",
  "DISPOSED",
  "UNKNOWN",
];

/** Plain, IPC-serializable failure. Never contains a non-cloneable Error. */
export interface HardwareFailure {
  readonly code: HardwareErrorCode;
  readonly message: string;
  readonly deviceId?: string;
  readonly kind?: DeviceKind;
  readonly cause?: string;
}

export type HardwareResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: HardwareFailure };

export class HardwareError extends Error {
  readonly code: HardwareErrorCode;
  readonly deviceId?: string;
  readonly kind?: DeviceKind;

  constructor(failure: HardwareFailure) {
    super(failure.message);
    this.name = "HardwareError";
    this.code = failure.code;
    this.deviceId = failure.deviceId;
    this.kind = failure.kind;
  }

  toFailure(): HardwareFailure {
    return {
      code: this.code,
      message: this.message,
      ...(this.deviceId === undefined ? {} : { deviceId: this.deviceId }),
      ...(this.kind === undefined ? {} : { kind: this.kind }),
    };
  }
}

export interface FailureContext {
  readonly deviceId?: string;
  readonly kind?: DeviceKind;
}

export function ok<T>(value: T): HardwareResult<T> {
  return { ok: true, value };
}

export function fail<T = never>(error: HardwareFailure): HardwareResult<T> {
  return { ok: false, error };
}

export function failure(
  code: HardwareErrorCode,
  message: string,
  context: FailureContext = {},
): HardwareFailure {
  return {
    code,
    message,
    ...(context.deviceId === undefined ? {} : { deviceId: context.deviceId }),
    ...(context.kind === undefined ? {} : { kind: context.kind }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asCode(value: unknown): HardwareErrorCode | undefined {
  return typeof value === "string" && HARDWARE_ERROR_CODES.some((code) => code === value)
    ? (value as HardwareErrorCode)
    : undefined;
}

function describe(value: unknown): string | undefined {
  if (value instanceof Error) return value.message;
  if (typeof value === "string") return value;
  if (isRecord(value) && typeof value.message === "string") return value.message;
  return undefined;
}

/** Convert anything thrown by a browser API, IPC bridge or native module. */
export function toFailure(
  value: unknown,
  fallbackCode: HardwareErrorCode = "UNKNOWN",
  context: FailureContext = {},
): HardwareFailure {
  if (value instanceof HardwareError) {
    const base = value.toFailure();
    return { ...base, ...(context.deviceId === undefined ? {} : { deviceId: context.deviceId }) };
  }

  if (isRecord(value)) {
    const code = asCode(value.code);
    const message = typeof value.message === "string" ? value.message : describe(value) ?? fallbackCode;
    if (code !== undefined) {
      return failure(code, message, context);
    }
    const name = typeof value.name === "string" ? value.name : "";
    if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") {
      return failure("PERMISSION_DENIED", message, context);
    }
    if (name === "NotFoundError") return failure("NOT_FOUND", message, context);
    if (name === "AbortError" || name === "TimeoutError") {
      return failure(name === "AbortError" ? "CANCELLED" : "TIMEOUT", message, context);
    }
    if (/timed?\s*out/i.test(message)) return failure("TIMEOUT", message, context);
    const cause = describe(value.cause);
    return {
      ...failure(fallbackCode, message, context),
      ...(cause === undefined ? {} : { cause }),
    };
  }

  if (value instanceof Error) {
    const message = value.message || value.name || fallbackCode;
    if (/timed?\s*out/i.test(message)) return failure("TIMEOUT", message, context);
    return failure(fallbackCode, message, context);
  }

  return failure(fallbackCode, describe(value) ?? fallbackCode, context);
}

/** Run untrusted code and always produce a typed result. */
export async function guard<T>(
  operation: () => Promise<T> | T,
  fallbackCode: HardwareErrorCode = "UNKNOWN",
  context: FailureContext = {},
): Promise<HardwareResult<T>> {
  try {
    return ok(await operation());
  } catch (error) {
    return fail(toFailure(error, fallbackCode, context));
  }
}
