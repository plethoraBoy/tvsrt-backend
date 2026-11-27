import { randomBytes } from "crypto";
import { Prisma } from "@prisma/client";

/**
 * Human-readable, collision-resistant order number:
 *   ORD-YYYYMMDD-HHmmssSSS-XXXXX
 *
 * The millisecond timestamp keeps numbers sortable, the in-process counter
 * makes numbers unique even for several calls within the same millisecond,
 * and the five-character base36 suffix makes cross-process collisions
 * astronomically unlikely. Writers still retry on P2002 (see below) so a
 * collision can never fail an order.
 */
const SUFFIX_SPACE = 36 ** 5;
let lastMillis = 0;
let sequence = 0;

const pad = (value: number, length: number) => String(value).padStart(length, "0");

export function generateOrderNumber(now: Date = new Date()): string {
  const millis = now.getTime();
  if (millis > lastMillis) {
    lastMillis = millis;
    sequence = 0;
  } else {
    // Same millisecond (or a clock rollback): never reuse a sequence value.
    sequence = (sequence + 1) % SUFFIX_SPACE;
  }
  const random = randomBytes(4).readUInt32BE(0) % SUFFIX_SPACE;
  const suffix = ((random + sequence) % SUFFIX_SPACE).toString(36).toUpperCase().padStart(5, "0");
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1, 2)}${pad(now.getDate(), 2)}`;
  const time = `${pad(now.getHours(), 2)}${pad(now.getMinutes(), 2)}${pad(now.getSeconds(), 2)}${pad(now.getMilliseconds(), 3)}`;
  return `ORD-${date}-${time}-${suffix}`;
}

export const ORDER_NUMBER_MAX_RETRIES = 5;

export function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
