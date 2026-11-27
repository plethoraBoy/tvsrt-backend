/** Pure IPv4/CIDR helpers for the restaurant LAN policy. No new dependency. */

export function normalizeIp(value: string | undefined | null): string {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  // Express behind a proxy reports ::ffff:192.168.x.x for IPv4 peers.
  const mapped = raw.startsWith("::ffff:") ? raw.slice(7) : raw;
  const withoutZone = mapped.split("%")[0];
  return withoutZone.replace(/^\[|\]$/g, "");
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    value = value * 256 + octet;
  }
  return value >>> 0;
}

/** True when an IPv4 address belongs to cidr (e.g. 192.168.0.0/16). */
export function cidrContains(cidr: string, address: string): boolean {
  const ip = normalizeIp(address);
  const [network, bitsRaw] = cidr.trim().split("/");
  const ipValue = ipv4ToInt(ip);
  const netValue = ipv4ToInt(network);
  if (ipValue === null || netValue === null) return false;
  const bits = bitsRaw === undefined ? 32 : Number(bitsRaw);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  if (bits === 0) return true;
  const mask = (0xffffffff << (32 - bits)) >>> 0;
  return (ipValue & mask) === (netValue & mask);
}

export function isAuthorizedRestaurantIp(address: string, cidrs: readonly string[]): boolean {
  const ip = normalizeIp(address);
  if (!ip) return false;
  if (ip === "::1" || ip === "localhost") return true;
  return cidrs.some((cidr) => cidrContains(cidr, ip));
}
