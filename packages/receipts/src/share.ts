import type { WhatsAppShareInput } from "./types";

const PLACEHOLDER = /\{(invoiceNumber|total|sellerName|issuedAt|tamilNote)\}/gu;

/**
 * Builds a wa.me link from a caller-supplied localized template.
 * No business wording is embedded in this package.
 */
export function buildWhatsAppShareUrl(input: WhatsAppShareInput): string {
  const values: Record<string, string> = {
    invoiceNumber: input.invoiceNumber,
    total: `${input.labels.currencySymbol}${input.total}`,
    sellerName: input.sellerName,
    issuedAt: input.issuedAt ?? "",
    tamilNote: input.labels.tamilUnicodeNote,
  };

  const message = input.labels.whatsappMessage.replace(PLACEHOLDER, (_match: string, key: string) => values[key] ?? "");
  const phoneDigits = (input.phoneNumber ?? "").replace(/\D/gu, "");
  const base = phoneDigits.length > 0 ? `https://wa.me/${phoneDigits}` : "https://wa.me/";
  return `${base}?text=${encodeURIComponent(message)}`;
}
