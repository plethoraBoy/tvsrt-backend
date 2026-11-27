import type { ReceiptBranding, ResolvedReceiptBranding } from "./brand";

/** Decimal money string supplied by the caller (for example "123.45"). */
export type MoneyValue = string;

export type PaperWidth = "58mm" | "80mm";
export type InvoiceFormat = "a4" | PaperWidth;

/**
 * All user-visible strings are supplied by the caller so receipts can be
 * localized without changing the rendering code.
 */
export interface ReceiptLabels {
  title: string;
  invoiceNumber: string;
  issuedAt: string;
  seller: string;
  buyer: string;
  gstin: string;
  placeOfSupply: string;
  hsnSac: string;
  item: string;
  quantity: string;
  rate: string;
  amount: string;
  subtotal: string;
  taxableValue: string;
  discount: string;
  cgst: string;
  sgst: string;
  igst: string;
  taxTotal: string;
  serviceCharge: string;
  deliveryCharge: string;
  grandTotal: string;
  paid: string;
  balance: string;
  paymentMethod: string;
  table: string;
  cashier: string;
  customer: string;
  thankYou: string;
  currencySymbol: string;
  tamilScriptLabel: string;
  tamilUnicodeNote: string;
  pdfTamilFallbackNote: string;
  whatsappMessage: string;
}

export interface GstAmounts {
  cgst: MoneyValue;
  sgst: MoneyValue;
  igst: MoneyValue;
}

export interface ReceiptParty {
  name: string;
  addressLines?: string[];
  phone?: string;
  email?: string;
  gstin?: string;
}

export interface ReceiptLineInput {
  name: string;
  quantity: number;
  unitPrice: MoneyValue;
  discount?: MoneyValue;
  taxableValue?: MoneyValue;
  taxRate?: string;
  hsnSac?: string;
  /** Already calculated by the domain layer; this package never computes tax. */
  taxTotal?: MoneyValue;
  total: MoneyValue;
}

export interface ReceiptTotals {
  subtotal: MoneyValue;
  discount: MoneyValue;
  taxableValue: MoneyValue;
  /** Already calculated by the domain layer; this package never computes tax. */
  gst: GstAmounts;
  taxTotal: MoneyValue;
  serviceCharge?: MoneyValue;
  deliveryCharge?: MoneyValue;
  grandTotal: MoneyValue;
  paid?: MoneyValue;
  balance?: MoneyValue;
}

export interface ReceiptMeta {
  table?: string;
  cashier?: string;
  customer?: string;
  interState?: boolean;
  placeOfSupply?: string;
  hsnSac?: string;
  notes?: string[];
}

export interface ReceiptSource extends ReceiptBranding {
  invoiceNumber: string;
  issuedAt: string;
  seller: ReceiptParty;
  buyer?: ReceiptParty;
  lines: ReceiptLineInput[];
  totals: ReceiptTotals;
  payment?: { method: string; reference?: string };
  meta?: ReceiptMeta;
  labels: ReceiptLabels;
}

export interface TamilFallbackMetadata {
  tamilFontRequired: boolean;
  detectedTamil: boolean;
  fallbackMode: "not-needed" | "unicode-fallback";
  embeddedPdfFontSupport: false;
  requiresTtfForEmbeddedPdf: true;
  unicodeNote: string;
  scriptLabel: string;
}

export interface TamilFallbackCapabilities {
  unicodeRange: string;
  standardPdfFontEmbedding: false;
  ttfRequiredForEmbeddedPdf: true;
  plainTextAndHtml: "unicode";
}

export interface ReceiptPartyView {
  name: string;
  addressLines: string[];
  phone?: string;
  email?: string;
  gstin?: string;
}

export type A4ColumnKey = "item" | "hsnSac" | "quantity" | "rate" | "amount";

export interface A4TotalRow {
  key: string;
  label: string;
  value: MoneyValue;
  emphasis: boolean;
}

export interface A4LineModel {
  name: string;
  hsnSac: string;
  quantity: string;
  unitPrice: MoneyValue;
  discount: MoneyValue;
  taxableValue: MoneyValue;
  taxRate: string;
  taxTotal: MoneyValue;
  total: MoneyValue;
}

export interface A4InvoiceModel {
  format: "a4";
  paperSize: { widthMm: 210; heightMm: 297; orientation: "portrait" };
  /** Resolved Sky View print branding; never undefined. */
  brand: ResolvedReceiptBranding;
  title: string;
  invoiceNumber: string;
  issuedAt: string;
  seller: ReceiptPartyView;
  buyer?: ReceiptPartyView;
  compliance: {
    gstin: string;
    placeOfSupply: string;
    hsnSac: string;
    interState: boolean;
  };
  columns: Array<{ key: A4ColumnKey; label: string }>;
  lines: A4LineModel[];
  totals: A4TotalRow[];
  gstBreakdown: A4TotalRow[];
  footer: { thankYou: string; notes: string[] };
  tamil: TamilFallbackMetadata;
}

export interface ThermalReceipt {
  format: PaperWidth;
  columns: number;
  /** Printable rows; none exceeds `columns` characters (code points). */
  lines: string[];
  /** Human-readable UTF-8 text, including the Tamil Unicode note when needed. */
  text: string;
  /** ESC-POS-ready payload: reset followed by the receipt text and paper cut. */
  payload: string;
  tamil: TamilFallbackMetadata;
}

export interface WhatsAppShareInput {
  invoiceNumber: string;
  total: MoneyValue;
  sellerName: string;
  issuedAt?: string;
  phoneNumber?: string;
  labels: ReceiptLabels;
}
