import { BadRequestException } from "@nestjs/common";
import { parseJsonValue, serializeJsonValue } from "../common/json-value";
import { ADMIN_ROLES, isSuperAdminRole } from "../common/permissions";

/** Admins may sync every operator's drafts; everyone else sees only their own. */
export function canReadAllDrafts(roleName: string | null | undefined): boolean {
  if (isSuperAdminRole(roleName)) return true;
  const role = roleName ?? "";
  return ADMIN_ROLES.has(role) || ADMIN_ROLES.has(role.trim().toUpperCase());
}

export function parseDraftKey(key: string): string {
  const trimmed = key?.trim();
  if (!trimmed) throw new BadRequestException("draft key is required");
  return trimmed;
}

/** Strings are treated as already-serialized JSON; other values are encoded. */
export function serializeDraftPayload(payload: unknown): string {
  return typeof payload === "string" ? payload : serializeJsonValue(payload);
}

export const parseDraftPayload = parseJsonValue;
