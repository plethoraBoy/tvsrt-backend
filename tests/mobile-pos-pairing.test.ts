import "reflect-metadata";
import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import {
  PairingTokenMiddleware,
  isPairingProtectedPath,
  pairingTokenMatches,
} from "../src/nest/common/pairing-token.middleware.js";

/** Pure unit tests: no Nest app, no Prisma, no HTTP server. */
function harness(path: string, headers: Record<string, unknown> = {}) {
  const next = vi.fn() as unknown as NextFunction;
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const req = {
    path,
    url: path,
    originalUrl: path,
    headers,
    id: "req-1",
  } as unknown as Request;
  const res = { status, json } as unknown as Response;
  return { req, res, next, status, json };
}

describe("mobile POS pairing token middleware", () => {
  it("protects only /api routes, leaving password reset and health public", () => {
    expect(isPairingProtectedPath("/api/menu-items")).toBe(true);
    expect(isPairingProtectedPath("/api/auth/pin-login")).toBe(true);
    expect(isPairingProtectedPath("/api/auth/password-reset/request")).toBe(false);
    expect(isPairingProtectedPath("/api/auth/password-reset/confirm")).toBe(false);
    expect(isPairingProtectedPath("/health")).toBe(false);
    expect(isPairingProtectedPath("/health/ready")).toBe(false);
    expect(isPairingProtectedPath("/docs")).toBe(false);
  });

  it("does constant-time, length-safe comparisons", () => {
    expect(pairingTokenMatches("secret", "secret")).toBe(true);
    expect(pairingTokenMatches("wrong", "secret")).toBe(false);
    expect(pairingTokenMatches("secret-longer", "secret")).toBe(false);
    expect(pairingTokenMatches(undefined, "secret")).toBe(false);
    expect(pairingTokenMatches(["secret"], "secret")).toBe(false);
  });

  it("does nothing when POS_PAIRING_TOKEN is unset or blank", () => {
    for (const configured of [undefined, "", "   "]) {
      const { req, res, next } = harness("/api/menu-items");
      new PairingTokenMiddleware(configured).use(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
    }
  });

  it("matches the path against the configured global prefix", () => {
    expect(isPairingProtectedPath("/api/menu-items", "api")).toBe(true);
    expect(isPairingProtectedPath("/v1/menu-items", "api")).toBe(false);
    expect(isPairingProtectedPath("/v1/menu-items", "v1")).toBe(true);
  });

  it("passes a paired /api request through", () => {
    const { req, res, next } = harness("/api/menu-items", { "x-pairing-token": "paired-secret" });
    new PairingTokenMiddleware("paired-secret").use(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("returns the standard Nest error envelope with code pairing.invalid", () => {
    const { req, res, next, status, json } = harness("/api/orders?search=abc", {
      "x-pairing-token": "wrong",
    });
    new PairingTokenMiddleware("paired-secret").use(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(401);
    expect(json).toHaveBeenCalledTimes(1);
    const body = json.mock.calls[0][0] as Record<string, unknown>;
    expect(body).toMatchObject({
      statusCode: 401,
      code: "pairing.invalid",
      error: "Unauthorized",
      path: "/api/orders?search=abc",
      requestId: "req-1",
    });
    expect(typeof body.message).toBe("string");
    expect(typeof body.timestamp).toBe("string");
  });

  it("skips exempt paths even when the token is configured", () => {
    for (const path of ["/health", "/api/auth/password-reset/request"]) {
      const { req, res, next } = harness(path);
      new PairingTokenMiddleware("paired-secret").use(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
    }
  });
});
