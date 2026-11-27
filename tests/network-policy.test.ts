import { describe, expect, it } from "vitest";
import { cidrContains, isAuthorizedRestaurantIp, normalizeIp } from "../src/nest/common/network-policy";
import { resolveRegisteredDeviceIds, resolveRestaurantLanCidrs } from "../src/config/runtime";

describe("restaurant LAN policy", () => {
  it("matches IPv4 addresses against CIDRs and maps IPv4-mapped IPv6", () => {
    expect(normalizeIp("::ffff:192.168.0.104")).toBe("192.168.0.104");
    expect(cidrContains("192.168.0.0/16", "192.168.4.12")).toBe(true);
    expect(cidrContains("192.168.0.0/16", "10.0.0.4")).toBe(false);
    expect(cidrContains("10.0.0.0/8", "10.1.2.3")).toBe(true);
  });

  it("accepts loopback and authorized private ranges, rejects public addresses", () => {
    const cidrs = resolveRestaurantLanCidrs({});
    expect(isAuthorizedRestaurantIp("::1", cidrs)).toBe(true);
    expect(isAuthorizedRestaurantIp("192.168.0.104", cidrs)).toBe(true);
    expect(isAuthorizedRestaurantIp("8.8.8.8", cidrs)).toBe(false);
    expect(isAuthorizedRestaurantIp("", cidrs)).toBe(false);
  });

  it("honours explicit operator configuration", () => {
    const cidrs = resolveRestaurantLanCidrs({ RESTAURANT_LAN_CIDRS: "203.0.113.0/24" });
    expect(cidrs).toEqual(["203.0.113.0/24"]);
    expect(isAuthorizedRestaurantIp("203.0.113.9", cidrs)).toBe(true);
    expect(isAuthorizedRestaurantIp("192.168.0.104", cidrs)).toBe(false);
    expect(resolveRegisteredDeviceIds({ RESTAURANT_DEVICE_IDS: " dev-1, dev-2 " })).toEqual([
      "dev-1",
      "dev-2",
    ]);
  });
});
