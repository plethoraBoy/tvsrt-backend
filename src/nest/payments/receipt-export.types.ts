/** Local structural types mirroring @restaurant-pos/receipts for the Nest runtime. */
export type MoneyValue = string;
export type PaperWidth = "58mm" | "80mm";
export type InvoiceFormat = "a4" | PaperWidth;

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
  taxTotal?: MoneyValue;
  total: MoneyValue;
}

export interface ReceiptTotals {
  subtotal: MoneyValue;
  discount: MoneyValue;
  taxableValue: MoneyValue;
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

export interface ReceiptSource {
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
