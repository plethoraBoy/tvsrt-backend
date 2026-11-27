import { resolveBrandName } from "./brand";
import { centerText, formatColumns, formatMoney, rule, wrapText } from "./format";
import { collectSourceTexts } from "./source";
import { buildTamilFallback } from "./tamil";
import type { PaperWidth, ReceiptSource, ThermalReceipt } from "./types";

export const THERMAL_COLUMNS: Record<PaperWidth, number> = {
  "58mm": 32,
  "80mm": 48,
};

const ESC_POS_INIT = "\u001b@";
const ESC_POS_CUT = "\u001bd\u0003";

/** Builds plain text plus an ESC-POS-ready payload for 58mm/80mm printers. */
export function buildThermalReceipt(source: ReceiptSource, paper: PaperWidth): ThermalReceipt {
  const { labels, totals, meta, payment } = source;
  const columns = THERMAL_COLUMNS[paper];
  const tamil = buildTamilFallback(collectSourceTexts(source), labels);
  const lines: string[] = [];

  const pushWrapped = (value: string): void => {
    lines.push(...wrapText(value, columns));
  };
  const pushRow = (left: string, right: string): void => {
    lines.push(...formatColumns(left, right, columns));
  };

  lines.push(centerText(resolveBrandName(source), columns));
  lines.push(centerText(labels.title, columns));
  pushRow(labels.invoiceNumber, source.invoiceNumber);
  pushRow(labels.issuedAt, source.issuedAt);
  lines.push(rule(columns));

  pushWrapped(labels.seller);
  pushWrapped(source.seller.name);
  for (const addressLine of source.seller.addressLines ?? []) pushWrapped(addressLine);
  if (source.seller.phone) pushWrapped(source.seller.phone);
  if (source.seller.gstin) pushRow(labels.gstin, source.seller.gstin);
  if (meta?.placeOfSupply) pushRow(labels.placeOfSupply, meta.placeOfSupply);

  if (source.buyer) {
    lines.push(rule(columns));
    pushWrapped(labels.buyer);
    pushWrapped(source.buyer.name);
    for (const addressLine of source.buyer.addressLines ?? []) pushWrapped(addressLine);
    if (source.buyer.gstin) pushRow(labels.gstin, source.buyer.gstin);
  }

  lines.push(rule(columns));
  pushRow(`${labels.item} / ${labels.quantity}`, labels.amount);
  lines.push(rule(columns));

  for (const line of source.lines) {
    pushRow(`${line.name} x${line.quantity}`, formatMoney(line.total, labels));
    if (line.taxRate) pushRow(labels.rate, line.taxRate);
    if (line.hsnSac) pushRow(labels.hsnSac, line.hsnSac);
  }

  lines.push(rule(columns));
  pushRow(labels.subtotal, formatMoney(totals.subtotal, labels));
  pushRow(labels.discount, formatMoney(totals.discount, labels));
  pushRow(labels.taxableValue, formatMoney(totals.taxableValue, labels));
  pushRow(labels.cgst, formatMoney(totals.gst.cgst, labels));
  pushRow(labels.sgst, formatMoney(totals.gst.sgst, labels));
  pushRow(labels.igst, formatMoney(totals.gst.igst, labels));
  pushRow(labels.taxTotal, formatMoney(totals.taxTotal, labels));
  if (totals.serviceCharge !== undefined) pushRow(labels.serviceCharge, formatMoney(totals.serviceCharge, labels));
  if (totals.deliveryCharge !== undefined) pushRow(labels.deliveryCharge, formatMoney(totals.deliveryCharge, labels));
  pushRow(labels.grandTotal, formatMoney(totals.grandTotal, labels));
  if (totals.paid !== undefined) pushRow(labels.paid, formatMoney(totals.paid, labels));
  if (totals.balance !== undefined) pushRow(labels.balance, formatMoney(totals.balance, labels));

  if (payment) {
    lines.push(rule(columns));
    pushRow(labels.paymentMethod, payment.method);
    if (payment.reference) pushWrapped(payment.reference);
  }

  const metaRows: Array<[string, string | undefined]> = [
    [labels.table, meta?.table],
    [labels.cashier, meta?.cashier],
    [labels.customer, meta?.customer],
    [labels.hsnSac, meta?.hsnSac],
  ];
  for (const [label, value] of metaRows) {
    if (value) pushRow(label, value);
  }

  for (const note of meta?.notes ?? []) pushWrapped(note);
  if (tamil.tamilFontRequired) pushWrapped(labels.tamilUnicodeNote);

  lines.push(rule(columns));
  lines.push(centerText(labels.thankYou, columns));

  const text = lines.join("\n");
  return {
    format: paper,
    columns,
    lines,
    text,
    payload: `${ESC_POS_INIT}${text}\n${ESC_POS_CUT}`,
    tamil,
  };
}
