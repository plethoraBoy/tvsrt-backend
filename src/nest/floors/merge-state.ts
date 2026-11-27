import { z } from "zod";

export const MERGE_SETTING_PREFIX = "tables.merge.groups.v1:";

export const mergeGroupSchema = z.object({
  id: z.string().min(1),
  branchId: z.string().min(1),
  floorId: z.string().min(1),
  tableIds: z.array(z.string().min(1)).min(2),
  primaryTableId: z.string().min(1),
  createdAt: z.string().min(1),
});

export type MergeGroup = z.infer<typeof mergeGroupSchema>;

export function mergeSettingKey(branchId: string): string {
  return `${MERGE_SETTING_PREFIX}${branchId}`;
}

export function parseMergeGroups(value: string | null | undefined): MergeGroup[] {
  if (!value) return [];
  try {
    const parsed = z.array(mergeGroupSchema).safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function serializeMergeGroups(groups: MergeGroup[]): string {
  return JSON.stringify(groups);
}

export function upsertMergeGroup(groups: MergeGroup[], group: MergeGroup): MergeGroup[] {
  const index = groups.findIndex((candidate) => candidate.id === group.id);
  if (index === -1) return [...groups, group];
  const next = [...groups];
  next[index] = group;
  return next;
}

export function removeMergeGroup(groups: MergeGroup[], groupId: string): MergeGroup[] {
  return groups.filter((group) => group.id !== groupId);
}

export function groupForTable(groups: MergeGroup[], tableId: string): MergeGroup | undefined {
  return groups.find((group) => group.tableIds.includes(tableId));
}

export function isMergedGuestTable(groups: MergeGroup[], tableId: string): boolean {
  const group = groupForTable(groups, tableId);
  return !!group && group.primaryTableId !== tableId;
}
