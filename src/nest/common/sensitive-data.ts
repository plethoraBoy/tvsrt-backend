/**
 * Shared redaction helpers for logs, audit payloads and error middleware.
 *
 * These helpers never mutate their input. They are deliberately conservative:
 * dropping a field from a diagnostic payload is preferable to persisting a
 * password, token, connection string or payment credential.
 */

const SENSITIVE_KEY =
  /(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|authorization|cookie|session|credential|passport|cvv|cvc|card|pan|otp|pin|signature)/i;

const REDACTIONS: Array<[RegExp, string]> = [
  [/(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s'"<>]+/gi, "[URL_REDACTED]"],
  [/file:[^\s'"<>]+\.(?:db|sqlite|sqlite3)/gi, "[FILE_URL_REDACTED]"],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[JWT_REDACTED]"],
  [/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "[AUTH_REDACTED]"],
  [
    /(["']?)\b(password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|authorization|cookie|session|credential|cvv|cvc|card|pan|otp|pin|signature)\b\1\s*[:=]\s*(["']?)[^\s,;"'}&]+\3/gi,
    "$2=[REDACTED]",
  ],
  [/(?<!\d)(?:\d{15,19}|\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{4})(?!\d)/g, "[CARD_REDACTED]"],
];

/** Redact credentials embedded in free text (URLs, JWTs, key=value pairs, card numbers). */
export function redactSensitiveText(value: string): string {
  let text = value;
  for (const [pattern, replacement] of REDACTIONS) text = text.replace(pattern, replacement);
  return text;
}

/** Clone a value into a JSON-safe, redacted structure suitable for storage or logging. */
export function sanitizeForStorage(value: unknown, seen = new WeakSet<object>(), depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactSensitiveText(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function" || typeof value === "symbol") return `[${typeof value}]`;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return { name: value.name, message: redactSensitiveText(value.message) };
  }
  if (typeof value === "object") {
    const candidate = value as { toFixed?: unknown; toString?: unknown };
    if (typeof candidate.toFixed === "function" && typeof candidate.toString === "function") {
      return Number(String(candidate.toString()));
    }
    if (seen.has(value)) return "[Circular]";
    if (depth >= 12) return "[DepthLimit]";
    seen.add(value);
    const entries = Object.entries(value).map(([key, entry]) => [
      key,
      SENSITIVE_KEY.test(key) ? "[REDACTED]" : sanitizeForStorage(entry, seen, depth + 1),
    ]);
    const clone: unknown = Array.isArray(value)
      ? (value as unknown[]).map((entry) => sanitizeForStorage(entry, seen, depth + 1))
      : Object.fromEntries(entries);
    seen.delete(value);
    return clone;
  }
  return String(value);
}

/** JSON stringify without throwing on cycles/BigInt/Decimal and without persisting secrets. */
export function safeJsonStringify(value: unknown): string | null {
  try {
    const json = JSON.stringify(sanitizeForStorage(value));
    return json ?? null;
  } catch {
    return JSON.stringify({ redacted: true, unserializable: true });
  }
}

/** Single-line, truncated and redacted text for logger calls. Never includes a stack trace. */
export function safeLogMessage(value: unknown, max = 500): string {
  let text: string;
  if (value instanceof Error) text = `${value.name}: ${value.message}`;
  else if (typeof value === "string") text = value;
  else text = safeJsonStringify(value) ?? String(value);

  text = redactSensitiveText(text).replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
