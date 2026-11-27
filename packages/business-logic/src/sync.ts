import type { ConflictResolution, OfflineOperation, SyncStatus } from "@restaurant-pos/types";

export type IdFactory = () => string;

export function createUuid(): string {
  const cryptoObject = globalThis.crypto as Crypto | undefined;
  if (cryptoObject?.randomUUID) return cryptoObject.randomUUID();
  return `xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx`.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    const value = character === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

export function createOfflineOperation<T>(
  input: Pick<OfflineOperation<T>, "type" | "payload"> & { idempotencyKey?: string },
  idFactory: IdFactory = createUuid
): OfflineOperation<T> {
  return {
    id: idFactory(),
    idempotencyKey: input.idempotencyKey ?? idFactory(),
    type: input.type,
    payload: input.payload,
    createdAt: new Date().toISOString(),
    attempts: 0,
    status: "PENDING"
  };
}

export function nextSyncStatus(attempts: number, maxAttempts = 5): SyncStatus {
  if (attempts <= 0) return "PENDING";
  if (attempts >= maxAttempts) return "FAILED";
  return "PENDING";
}

export interface VersionedRecord {
  id: string;
  updatedAt: string;
  version: number;
}

export function resolveSyncConflict<T extends VersionedRecord>(
  local: T,
  remote: T,
  resolution: ConflictResolution
): { action: "USE_LOCAL" | "USE_REMOTE" | "MANUAL"; value: T | null } {
  if (resolution === "LOCAL_WINS") return { action: "USE_LOCAL", value: local };
  if (resolution === "SERVER_WINS") return { action: "USE_REMOTE", value: remote };

  const localIsNewer = local.version > remote.version || (local.version === remote.version && local.updatedAt > remote.updatedAt);
  if (localIsNewer || remote.version === local.version) return { action: "MANUAL", value: null };
  return { action: "USE_REMOTE", value: remote };
}
