/**
 * `Setting.value` and `PosDraft.payload` are plain TEXT columns. Values are
 * stored as JSON strings and decoded defensively so rows written by older
 * versions (which stored bare strings) keep working.
 */
export function serializeJsonValue(value: unknown): string {
  if (value === undefined) return "null";
  const encoded = JSON.stringify(value);
  return encoded === undefined ? "null" : encoded;
}

export function parseJsonValue(raw: string | null | undefined): unknown {
  if (raw === null || raw === undefined) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}
