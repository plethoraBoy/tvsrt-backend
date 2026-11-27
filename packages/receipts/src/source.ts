import { resolveBrandName } from "./brand";
import type { ReceiptLabels, ReceiptParty, ReceiptPartyView, ReceiptSource } from "./types";

const TAMIL_METADATA_LABELS = new Set<keyof ReceiptLabels>([
  "tamilScriptLabel",
  "tamilUnicodeNote",
  "pdfTamilFallbackNote",
]);

export function toPartyView(party: ReceiptParty): ReceiptPartyView;
export function toPartyView(party: ReceiptParty | undefined): ReceiptPartyView | undefined;
export function toPartyView(party: ReceiptParty | undefined): ReceiptPartyView | undefined {
  if (!party) return undefined;
  return {
    name: party.name,
    addressLines: party.addressLines ?? [],
    ...(party.phone ? { phone: party.phone } : {}),
    ...(party.email ? { email: party.email } : {}),
    ...(party.gstin ? { gstin: party.gstin } : {}),
  };
}

/** Every string that may be printed, used for Tamil font detection. */
export function collectSourceTexts(source: ReceiptSource): string[] {
  const values: Array<string | undefined> = [
    resolveBrandName(source),
    source.invoiceNumber,
    source.issuedAt,
    ...Object.keys(source.labels)
      .map((key) => key as keyof ReceiptLabels)
      .filter((key) => !TAMIL_METADATA_LABELS.has(key))
      .map((key) => source.labels[key]),
    source.seller.name,
    source.seller.phone,
    source.seller.email,
    source.seller.gstin,
    ...(source.seller.addressLines ?? []),
    source.buyer?.name,
    source.buyer?.phone,
    source.buyer?.email,
    source.buyer?.gstin,
    ...(source.buyer?.addressLines ?? []),
    source.payment?.method,
    source.payment?.reference,
    source.meta?.table,
    source.meta?.cashier,
    source.meta?.customer,
    source.meta?.placeOfSupply,
    source.meta?.hsnSac,
    ...(source.meta?.notes ?? []),
    source.totals.subtotal,
    source.totals.discount,
    source.totals.taxableValue,
    source.totals.gst.cgst,
    source.totals.gst.sgst,
    source.totals.gst.igst,
    source.totals.taxTotal,
    source.totals.grandTotal,
    source.totals.paid,
    source.totals.balance,
  ];

  for (const line of source.lines) {
    values.push(
      line.name,
      line.unitPrice,
      line.discount,
      line.taxableValue,
      line.taxRate,
      line.hsnSac,
      line.taxTotal,
      line.total
    );
  }

  return values.filter((value): value is string => typeof value === "string");
}
