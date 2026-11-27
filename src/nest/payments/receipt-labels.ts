import { BadRequestException } from "@nestjs/common";
import { resolveRequestLocale, translate, type LocaleRequest } from "../common/i18n";
import type { ReceiptLabels } from "./receipt-export.types";

const LABEL_KEYS: readonly (keyof ReceiptLabels)[] = [
  "title",
  "invoiceNumber",
  "issuedAt",
  "seller",
  "buyer",
  "gstin",
  "placeOfSupply",
  "hsnSac",
  "item",
  "quantity",
  "rate",
  "amount",
  "subtotal",
  "taxableValue",
  "discount",
  "cgst",
  "sgst",
  "igst",
  "taxTotal",
  "serviceCharge",
  "deliveryCharge",
  "grandTotal",
  "paid",
  "balance",
  "paymentMethod",
  "table",
  "cashier",
  "customer",
  "thankYou",
  "currencySymbol",
  "tamilScriptLabel",
  "tamilUnicodeNote",
  "pdfTamilFallbackNote",
  "whatsappMessage",
];

const LABEL_KEY_MAP: Readonly<Record<keyof ReceiptLabels, string>> = {
  title: "receipt.labels.title",
  invoiceNumber: "receipt.labels.invoiceNumber",
  issuedAt: "receipt.labels.issuedAt",
  seller: "receipt.labels.seller",
  buyer: "receipt.labels.buyer",
  gstin: "receipt.labels.gstin",
  placeOfSupply: "receipt.labels.placeOfSupply",
  hsnSac: "receipt.labels.hsnSac",
  item: "receipt.labels.item",
  quantity: "receipt.labels.quantity",
  rate: "receipt.labels.rate",
  amount: "receipt.labels.amount",
  subtotal: "receipt.labels.subtotal",
  taxableValue: "receipt.labels.taxableValue",
  discount: "receipt.labels.discount",
  cgst: "receipt.labels.cgst",
  sgst: "receipt.labels.sgst",
  igst: "receipt.labels.igst",
  taxTotal: "receipt.labels.taxTotal",
  serviceCharge: "receipt.labels.serviceCharge",
  deliveryCharge: "receipt.labels.deliveryCharge",
  grandTotal: "receipt.labels.grandTotal",
  paid: "receipt.labels.paid",
  balance: "receipt.labels.balance",
  paymentMethod: "receipt.labels.paymentMethod",
  table: "receipt.labels.table",
  cashier: "receipt.labels.cashier",
  customer: "receipt.labels.customer",
  thankYou: "receipt.labels.thankYou",
  currencySymbol: "receipt.labels.currencySymbol",
  tamilScriptLabel: "receipt.labels.tamilScriptLabel",
  tamilUnicodeNote: "receipt.labels.tamilUnicodeNote",
  pdfTamilFallbackNote: "receipt.labels.pdfTamilFallbackNote",
  whatsappMessage: "receipt.labels.whatsappMessage",
};

function labelsFromCatalog(locale: Parameters<typeof translate>[0]): ReceiptLabels {
  const labels = {} as ReceiptLabels;
  for (const key of LABEL_KEYS) {
    labels[key] = translate(locale, LABEL_KEY_MAP[key]);
  }
  return labels;
}

function parseOverrides(raw: string | undefined): Partial<ReceiptLabels> {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new BadRequestException("api.errors.invalidReceiptLabels");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new BadRequestException("api.errors.invalidReceiptLabels");
  }

  const source = parsed as Record<string, unknown>;
  const result: Partial<ReceiptLabels> = {};
  for (const key of LABEL_KEYS) {
    const value = source[key];
    if (typeof value === "string") result[key] = value;
  }
  return result;
}

/**
 * Resolves receipt labels from the shared catalog using the query locale,
 * locale cookie, then Accept-Language. Explicit per-request overrides win.
 */
export function resolveReceiptLabels(
  raw: string | undefined,
  acceptLanguage: string | undefined,
  locale?: string | string[],
  request?: LocaleRequest
): ReceiptLabels {
  const query: Record<string, unknown> = { ...(request?.query ?? {}) };
  if (locale !== undefined) query.locale = locale;
  const headers: Record<string, unknown> = { ...(request?.headers ?? {}) };
  if (acceptLanguage !== undefined) headers["accept-language"] = acceptLanguage;

  const resolved = resolveRequestLocale({ headers, cookies: request?.cookies, query }, query);
  return { ...labelsFromCatalog(resolved), ...parseOverrides(raw) };
}
