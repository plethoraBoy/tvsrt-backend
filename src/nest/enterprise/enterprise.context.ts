import { NotFoundException, UnauthorizedException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Request } from "express";
import type { AuthenticatedUser } from "../common/decorators/current-user.decorator";
import {
  findEnterpriseDescriptor,
  type EnterpriseDescriptor,
  type EnterpriseSurface,
} from "./enterprise.registry";

export interface EnterpriseContext {
  user: AuthenticatedUser;
  requestId: string;
  device: string | null;
  ip: string | null;
  reason: string | null;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Build the audit metadata shared by every enterprise action. */
export function enterpriseContext(req: Request, user: AuthenticatedUser | undefined, source?: unknown): EnterpriseContext {
  if (!user) throw new UnauthorizedException("Unauthorized");
  const headers = req.headers as Record<string, string | string[] | undefined>;
  const requestId = firstHeader(headers["x-request-id"])?.trim() || randomUUID();
  const headerReason = firstHeader(headers["x-reason"])?.trim() || null;
  let reason = headerReason;
  if (source && typeof source === "object" && !Array.isArray(source)) {
    const candidate = (source as Record<string, unknown>).reason;
    if (typeof candidate === "string" && candidate.trim()) reason = candidate.trim();
  }
  return {
    user,
    requestId,
    // Supertest and some integrations omit User-Agent; still record a value so
    // the audit detail is always present.
    device: firstHeader(headers["user-agent"])?.trim() || "unknown",
    ip: req.ip || null,
    reason,
  };
}

export function requireDescriptor(key: string, surface?: EnterpriseSurface): EnterpriseDescriptor {
  const descriptor = findEnterpriseDescriptor(key, surface);
  if (!descriptor) throw new NotFoundException(`Unknown enterprise ${surface ?? ""} key: ${key}`);
  return descriptor;
}
