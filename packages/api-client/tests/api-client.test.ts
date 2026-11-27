import { describe, expect, it, vi } from "vitest";
import { ApiClient, MemoryTokenStorage } from "../src/index";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

describe("ApiClient", () => {
  it("sends auth and idempotency headers on writes", async () => {
    const storage = new MemoryTokenStorage();
    storage.setTokens({ accessToken: "access", refreshToken: "refresh" });
    const fetchImpl = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) => jsonResponse({ ok: true })
    );
    const client = new ApiClient({
      baseUrl: "/api",
      storage,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      idempotencyKeyFactory: () => "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
    });

    await client.post("/orders", { tableId: "t1" });
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("/api/orders");
    expect(init?.headers instanceof Headers).toBe(true);
    const headers = init?.headers as Headers;
    expect(headers.get("Authorization")).toBe("Bearer access");
    expect(headers.get("Idempotency-Key")).toBe("3f2504e0-4f89-41d3-9a0c-0305e82c3301");
  });

  it("refreshes once after a 401 and retries the original request", async () => {
    const storage = new MemoryTokenStorage();
    storage.setTokens({ accessToken: "stale", refreshToken: "refresh" });
    let orderCalls = 0;
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes("/auth/refresh")) return jsonResponse({ accessToken: "fresh", refreshToken: "refresh-2" });
      orderCalls += 1;
      return orderCalls === 1 ? jsonResponse({ message: "expired" }, 401) : jsonResponse({ id: "order-1" });
    });
    const client = new ApiClient({ baseUrl: "/api", storage, fetchImpl: fetchImpl as unknown as typeof fetch });

    const result = await client.get<{ id: string }>("/orders/order-1");
    expect(result.id).toBe("order-1");
    expect(orderCalls).toBe(2);
    expect(storage.getTokens()?.accessToken).toBe("fresh");
  });

  it("keeps the session when refresh fails because the network is down", async () => {
    const storage = new MemoryTokenStorage();
    storage.setTokens({ accessToken: "stale", refreshToken: "refresh" });
    const onUnauthorized = vi.fn();
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes("/auth/refresh")) throw new TypeError("network down");
      return jsonResponse({ message: "expired" }, 401);
    });
    const client = new ApiClient({
      baseUrl: "/api",
      storage,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      onUnauthorized,
    });

    await expect(client.get("/orders/order-1")).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(storage.getTokens()?.accessToken).toBe("stale");
  });

  it("ends the session when refresh is definitively rejected", async () => {
    const storage = new MemoryTokenStorage();
    storage.setTokens({ accessToken: "stale", refreshToken: "refresh" });
    const onUnauthorized = vi.fn();
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes("/auth/refresh")) return jsonResponse({ message: "invalid refresh token" }, 401);
      return jsonResponse({ message: "expired" }, 401);
    });
    const client = new ApiClient({
      baseUrl: "/api",
      storage,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      onUnauthorized,
    });

    await expect(client.get("/orders/order-1")).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(storage.getTokens()).toBeNull();
  });
});
