import "reflect-metadata";
import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  integrationStatus,
  resolveIntegrationConfig,
} from "../src/config/integrations.js";
import { IntegrationsService } from "../src/integrations/integrations.service.js";

const baseEnv: NodeJS.ProcessEnv = {
  INTEGRATIONS_ENABLED: "true",
  WHATSAPP_ENABLED: "true",
  WHATSAPP_PHONE_NUMBER_ID: "phone-123",
  WHATSAPP_ACCESS_TOKEN: "long-lived-token",
  WHATSAPP_APP_SECRET: "app-secret",
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: "verify-token",
  PAYMENTS_ENABLED: "true",
  PAYMENTS_PROVIDER: "test-adapter",
  PAYMENTS_PROVIDER_BASE_URL: "https://payments.example.com",
  PAYMENTS_MERCHANT_ID: "merchant-1",
  PAYMENTS_API_KEY: "key-1",
  PAYMENTS_API_SECRET: "secret-1",
  PAYMENTS_WEBHOOK_SECRET: "webhook-secret",
};

function requestStub() {
  return { ip: "127.0.0.1", headers: { "user-agent": "vitest" } } as never;
}

function serviceFor(env: NodeJS.ProcessEnv = baseEnv) {
  const config = resolveIntegrationConfig(env);
  const audit = { record: vi.fn().mockResolvedValue(undefined) } as never;
  return { config, service: new IntegrationsService(config, audit), audit };
}

describe("integration configuration registry", () => {
  it("is fully disabled by default", () => {
    const config = resolveIntegrationConfig({});
    const status = integrationStatus(config);
    expect(status.enabled).toBe(false);
    expect(status.whatsapp.enabled).toBe(false);
    expect(status.whatsapp.configured).toBe(false);
    expect(status.payments.provider).toBe("none");
    expect(status.auditEnabled).toBe(true);
    expect(status.outboxEnabled).toBe(false);
  });

  it("disables every provider when the global kill switch is off", () => {
    const config = resolveIntegrationConfig({ ...baseEnv, INTEGRATIONS_ENABLED: "false" });
    expect(config.whatsapp.enabled).toBe(false);
    expect(config.payments.enabled).toBe(false);
  });

  it("fails fast for an enabled provider with missing or placeholder secrets", () => {
    expect(() =>
      resolveIntegrationConfig({
        INTEGRATIONS_ENABLED: "true",
        WHATSAPP_ENABLED: "true",
        WHATSAPP_PHONE_NUMBER_ID: "phone-123",
        WHATSAPP_ACCESS_TOKEN: "change-me",
      }),
    ).toThrow(/WHATSAPP_ACCESS_TOKEN/);

    expect(() =>
      resolveIntegrationConfig({
        INTEGRATIONS_ENABLED: "true",
        PAYMENTS_ENABLED: "true",
        PAYMENTS_PROVIDER: "none",
      }),
    ).toThrow(/PAYMENTS_PROVIDER/);
  });

  it("never exposes credentials in the operator status view", () => {
    const { config } = serviceFor();
    const serialized = JSON.stringify(integrationStatus(config));
    for (const secret of ["long-lived-token", "app-secret", "secret-1", "webhook-secret"]) {
      expect(serialized).not.toContain(secret);
    }
  });
});

describe("integration webhook verification", () => {
  it("verifies the WhatsApp challenge with constant-time token comparison", () => {
    const { service } = serviceFor();
    expect(service.verifyWhatsAppChallenge("subscribe", "verify-token", "challenge-123")).toBe("challenge-123");
    expect(service.verifyWhatsAppChallenge("subscribe", "wrong-token", "challenge-123")).toBeUndefined();
    expect(service.verifyWhatsAppChallenge("unsubscribe", "verify-token", "challenge-123")).toBeUndefined();
  });

  it("accepts a valid WhatsApp HMAC and rejects tampered or missing signatures", () => {
    const { service, audit } = serviceFor();
    const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ id: "wamid.1" }] } }] }] });
    const signature = `sha256=${createHmac("sha256", "app-secret").update(body).digest("hex")}`;

    expect(() =>
      service.verifyWebhookSignature("whatsapp", body, signature, "wamid.1", requestStub()),
    ).not.toThrow();
    expect(() =>
      service.verifyWebhookSignature("whatsapp", `${body} `, signature, "wamid.1", requestStub()),
    ).toThrow(/Invalid integration webhook signature/);
    expect(() =>
      service.verifyWebhookSignature("whatsapp", body, undefined, "wamid.1", requestStub()),
    ).toThrow(/not configured or is missing a signature/);
    expect(audit.record).toHaveBeenCalled();
  });

  it("accepts timestamped payment signatures within tolerance and claims each event once", () => {
    const { service } = serviceFor();
    const body = JSON.stringify({ event: { id: "evt_123" } });
    const timestamp = Math.floor(Date.now() / 1000);
    const digest = createHmac("sha256", "webhook-secret")
      .update(`${timestamp}.${body}`)
      .digest("hex");
    const signature = `t=${timestamp},v1=${digest}`;

    expect(() =>
      service.verifyWebhookSignature("payments", body, signature, "evt_123", requestStub()),
    ).not.toThrow();
    expect(service.claimEvent("payments", "evt_123", requestStub())).toBe(true);
    expect(service.claimEvent("payments", "evt_123", requestStub())).toBe(false);

    const stale = timestamp - 4000;
    const staleDigest = createHmac("sha256", "webhook-secret")
      .update(`${stale}.${body}`)
      .digest("hex");
    expect(() =>
      service.verifyWebhookSignature("payments", body, `t=${stale},v1=${staleDigest}`, "evt_124", requestStub()),
    ).toThrow(/Invalid integration webhook signature/);
  });
});
