import type { IntegrationFrameworkConfig } from "../config/integrations.js";

export class IntegrationNotConfiguredError extends Error {
  constructor(provider: string) {
    super(`${provider} integration is not configured or is disabled`);
    this.name = "IntegrationNotConfiguredError";
  }
}

export interface WhatsAppTemplateMessage {
  to: string;
  templateName: string;
  languageCode: string;
  components?: unknown[];
}

export interface WhatsAppSendResult {
  providerMessageId: string;
}

export interface WhatsAppAdapter {
  readonly provider: "cloud-api" | "none";
  sendTemplateMessage(message: WhatsAppTemplateMessage): Promise<WhatsAppSendResult>;
}

export interface PaymentIntentInput {
  orderId: string;
  amountMinor: number;
  currency: string;
  idempotencyKey: string;
  method: "card" | "upi";
}

export interface PaymentIntentResult {
  providerPaymentId: string;
  status: "requires_capture" | "processing";
}

export interface PaymentAdapter {
  readonly provider: string;
  createIntent(input: PaymentIntentInput): Promise<PaymentIntentResult>;
  capturePayment(providerPaymentId: string, idempotencyKey: string): Promise<void>;
  refundPayment(providerPaymentId: string, amountMinor: number, idempotencyKey: string): Promise<void>;
  fetchStatus(providerPaymentId: string): Promise<string>;
}

const disabledWhatsApp: WhatsAppAdapter = {
  provider: "none",
  async sendTemplateMessage() {
    throw new IntegrationNotConfiguredError("WhatsApp");
  },
};

const disabledPayments: PaymentAdapter = {
  provider: "none",
  async createIntent() {
    throw new IntegrationNotConfiguredError("Payment gateway");
  },
  async capturePayment() {
    throw new IntegrationNotConfiguredError("Payment gateway");
  },
  async refundPayment() {
    throw new IntegrationNotConfiguredError("Payment gateway");
  },
  async fetchStatus() {
    throw new IntegrationNotConfiguredError("Payment gateway");
  },
};

/**
 * Minimal WhatsApp Cloud API adapter. It is selected only when configuration
 * is explicitly enabled; local flows otherwise keep their wa.me share URL and
 * never claim a message was delivered.
 */
class CloudApiWhatsAppAdapter implements WhatsAppAdapter {
  readonly provider = "cloud-api" as const;

  constructor(private readonly config: IntegrationFrameworkConfig) {}

  async sendTemplateMessage(message: WhatsAppTemplateMessage): Promise<WhatsAppSendResult> {
    const { whatsapp } = this.config;
    if (!whatsapp.enabled || !whatsapp.phoneNumberId || !whatsapp.accessToken) {
      throw new IntegrationNotConfiguredError("WhatsApp");
    }
    const url = `${whatsapp.baseUrl.replace(/\/+$/, "")}/${whatsapp.apiVersion}/${whatsapp.phoneNumberId}/messages`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${whatsapp.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: message.to,
        type: "template",
        template: {
          name: message.templateName,
          language: { code: message.languageCode },
          components: message.components ?? [],
        },
      }),
      signal: AbortSignal.timeout(this.config.payments.timeoutMs),
    });
    if (!response.ok) {
      throw new Error(`WhatsApp provider rejected the message (${response.status})`);
    }
    const payload = (await response.json()) as { messages?: Array<{ id?: string }> };
    const providerMessageId = payload.messages?.[0]?.id;
    if (!providerMessageId) throw new Error("WhatsApp provider response did not include a message id");
    return { providerMessageId };
  }
}

export interface IntegrationAdapters {
  whatsapp: WhatsAppAdapter;
  payments: PaymentAdapter;
}

/**
 * Provider registry. Only adapters explicitly implemented here can be
 * selected. Adding a PSP means implementing `PaymentAdapter` and extending this
 * factory; no client code should ever call a provider directly.
 */
export function createIntegrationAdapters(config: IntegrationFrameworkConfig): IntegrationAdapters {
  const whatsapp =
    config.whatsapp.enabled && config.whatsapp.phoneNumberId && config.whatsapp.accessToken
      ? new CloudApiWhatsAppAdapter(config)
      : disabledWhatsApp;

  // A real PSP adapter is not implemented yet. The disabled adapter preserves
  // record-and-confirm behavior and makes the gap explicit at runtime.
  const payments = disabledPayments;

  return { whatsapp, payments };
}
