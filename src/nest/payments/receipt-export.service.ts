import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { D, round2, str } from "../common/money";
import { PrismaService } from "../prisma/prisma.service";
import { DEFAULT_BRAND_NAME, DEFAULT_LOGO_PATH, ReceiptPdfService } from "./receipt-pdf.service";
import type {
  InvoiceFormat,
  PaperWidth,
  ReceiptLabels,
  ReceiptLineInput,
  ReceiptMeta,
  ReceiptParty,
  ReceiptSource,
} from "./receipt-export.types";

const INVOICE_INCLUDE = {
  order: {
    include: {
      items: { include: { addons: true, menuItem: true } },
      branch: { include: { restaurant: true } },
      table: true,
      customer: true,
      payments: true,
      createdBy: { select: { name: true } },
    },
  },
} satisfies Prisma.InvoiceInclude;

export interface ReceiptRequestOptions {
  placeOfSupply?: string;
  hsnSac?: string;
  phone?: string;
  /** Optional per-request print branding; defaults are canonical. */
  brandName?: string;
  logoDataUrl?: string;
  logoPath?: string;
}

/** Receipt source with optional branding fields (backward compatible). */
interface BrandedReceiptSource extends ReceiptSource {
  brandName?: string;
  logoDataUrl?: string;
  logoPath?: string;
}

const THERMAL_COLUMNS: Record<PaperWidth, number> = { "58mm": 32, "80mm": 48 };
const ESC_POS_INIT = "\u001b@";
const ESC_POS_CUT = "\u001bd\u0003";

function splitAddress(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .split(/\r?\n|,/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function codePointLength(value: string): number {
  return Array.from(value).length;
}

function wrapText(value: string, columns: number): string[] {
  if (columns < 1) return [""];
  const output: string[] = [];
  for (const paragraph of value.split(/\r?\n/u)) {
    const words = paragraph.split(/\s+/u).filter((word) => word.length > 0);
    if (words.length === 0) {
      output.push("");
      continue;
    }
    let current = "";
    for (const word of words) {
      const candidate = current.length === 0 ? word : `${current} ${word}`;
      if (codePointLength(candidate) <= columns) {
        current = candidate;
        continue;
      }
      if (current.length > 0) {
        output.push(current);
        current = "";
      }
      if (codePointLength(word) <= columns) {
        current = word;
        continue;
      }
      const points = Array.from(word);
      for (let index = 0; index < points.length; index += columns) {
        output.push(points.slice(index, index + columns).join(""));
      }
    }
    if (current.length > 0) output.push(current);
  }
  return output;
}

function thermalRow(left: string, right: string, columns: number): string[] {
  if (codePointLength(right) >= columns) return wrapText(right, columns);
  const leftWidth = Math.max(1, columns - codePointLength(right) - 1);
  return wrapText(left, leftWidth).map((line, index) => {
    const prefix = index === 0 ? line.padEnd(leftWidth) : "".padEnd(leftWidth);
    return `${prefix}${index === 0 ? right : ""}`.trimEnd();
  });
}

function money(value: string, labels: ReceiptLabels): string {
  return `${labels.currencySymbol}${value}`;
}

function sourceContainsTamil(source: BrandedReceiptSource): boolean {
  const values: Array<string | undefined> = [
    source.brandName,
    source.lines.map((line) => line.name).join(" "),
    source.seller.name,
    source.buyer?.name,
    ...(source.seller.addressLines ?? []),
    ...(source.buyer?.addressLines ?? []),
    ...(source.meta?.notes ?? []),
  ];
  return values.some((value) => typeof value === "string" && /\p{Script=Tamil}/u.test(value));
}

function buildThermalPayload(source: BrandedReceiptSource, paper: PaperWidth): string {
  const columns = THERMAL_COLUMNS[paper];
  const { labels, totals, meta, payment } = source;
  const lines: string[] = [];
  const push = (value: string): void => {
    lines.push(...wrapText(value, columns));
  };
  const row = (left: string, right: string): void => {
    lines.push(...thermalRow(left, right, columns));
  };
  const rule = "-".repeat(columns);

  lines.push((source.brandName?.trim() || DEFAULT_BRAND_NAME).slice(0, columns));
  lines.push(labels.title.slice(0, columns));
  row(labels.invoiceNumber, source.invoiceNumber);
  row(labels.issuedAt, source.issuedAt);
  lines.push(rule);

  push(labels.seller);
  push(source.seller.name);
  for (const line of source.seller.addressLines ?? []) push(line);
  if (source.seller.gstin) row(labels.gstin, source.seller.gstin);
  if (meta?.placeOfSupply) row(labels.placeOfSupply, meta.placeOfSupply);
  if (source.buyer) {
    lines.push(rule);
    push(labels.buyer);
    push(source.buyer.name);
    if (source.buyer.gstin) row(labels.gstin, source.buyer.gstin);
  }

  lines.push(rule);
  row(`${labels.item} / ${labels.quantity}`, labels.amount);
  lines.push(rule);
  for (const line of source.lines) {
    row(`${line.name} x${line.quantity}`, money(line.total, labels));
    if (line.taxRate) row(labels.rate, line.taxRate);
  }

  lines.push(rule);
  row(labels.subtotal, money(totals.subtotal, labels));
  row(labels.discount, money(totals.discount, labels));
  row(labels.taxableValue, money(totals.taxableValue, labels));
  row(labels.cgst, money(totals.gst.cgst, labels));
  row(labels.sgst, money(totals.gst.sgst, labels));
  row(labels.igst, money(totals.gst.igst, labels));
  row(labels.taxTotal, money(totals.taxTotal, labels));
  if (totals.serviceCharge !== undefined) row(labels.serviceCharge, money(totals.serviceCharge, labels));
  if (totals.deliveryCharge !== undefined) row(labels.deliveryCharge, money(totals.deliveryCharge, labels));
  row(labels.grandTotal, money(totals.grandTotal, labels));
  if (totals.paid !== undefined) row(labels.paid, money(totals.paid, labels));
  if (totals.balance !== undefined) row(labels.balance, money(totals.balance, labels));

  if (payment) {
    lines.push(rule);
    row(labels.paymentMethod, payment.method);
    if (payment.reference) push(payment.reference);
  }
  for (const note of meta?.notes ?? []) push(note);
  if (sourceContainsTamil(source)) push(labels.tamilUnicodeNote);
  lines.push(rule);
  lines.push(labels.thankYou.slice(0, columns));

  const text = lines.join("\n");
  return `${ESC_POS_INIT}${text}\n${ESC_POS_CUT}`;
}

function buildWhatsAppUrl(source: ReceiptSource, phone: string | undefined): string {
  const values: Record<string, string> = {
    invoiceNumber: source.invoiceNumber,
    total: money(source.totals.grandTotal, source.labels),
    sellerName: source.seller.name,
    issuedAt: source.issuedAt,
    tamilNote: sourceContainsTamil(source) ? source.labels.tamilUnicodeNote : "",
  };
  const message = source.labels.whatsappMessage.replace(
    /\{(invoiceNumber|total|sellerName|issuedAt|tamilNote)\}/gu,
    (_match: string, key: string) => values[key] ?? ""
  );
  const digits = (phone ?? "").replace(/\D/gu, "");
  const base = digits.length > 0 ? `https://wa.me/${digits}` : "https://wa.me/";
  return `${base}?text=${encodeURIComponent(message)}`;
}

@Injectable()
export class ReceiptExportService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ReceiptPdfService) private readonly pdf: ReceiptPdfService
  ) {}

  async renderPdf(
    id: string,
    format: InvoiceFormat,
    labels: ReceiptLabels,
    options: ReceiptRequestOptions
  ): Promise<Buffer> {
    const source = await this.buildSource(id, labels, options);
    return this.pdf.render(source, format);
  }

  async renderReceipt(
    id: string,
    paper: PaperWidth,
    labels: ReceiptLabels,
    options: ReceiptRequestOptions
  ): Promise<string> {
    return buildThermalPayload(await this.buildSource(id, labels, options), paper);
  }

  async buildShareUrl(id: string, labels: ReceiptLabels, options: ReceiptRequestOptions): Promise<string> {
    return buildWhatsAppUrl(await this.buildSource(id, labels, options), options.phone);
  }

  private async buildSource(
    id: string,
    labels: ReceiptLabels,
    options: ReceiptRequestOptions
  ): Promise<BrandedReceiptSource> {
    const invoice = await this.prisma.invoice.findUnique({ where: { id }, include: INVOICE_INCLUDE });
    if (!invoice) throw new NotFoundException(`Invoice ${id} not found`);

    const order = invoice.order;
    const restaurant = order.branch?.restaurant;
    const branchPhone = order.branch?.phone ?? restaurant?.phone;
    const seller: ReceiptParty = {
      name: restaurant?.name ?? order.branch?.name ?? "",
      addressLines: splitAddress(restaurant?.address ?? order.branch?.address),
      ...(branchPhone ? { phone: branchPhone } : {}),
      ...(restaurant?.gstin ? { gstin: restaurant.gstin } : {}),
    };
    const buyer: ReceiptParty | undefined = order.customer
      ? {
          name: order.customer.name,
          addressLines: splitAddress(order.customer.address),
          ...(order.customer.phone ? { phone: order.customer.phone } : {}),
        }
      : undefined;

    const paid = order.payments
      .filter((payment) => payment.status === "SUCCESS")
      .reduce((sum, payment) => sum.plus(D(payment.amount)), D(0));
    const balance = D(invoice.total).minus(paid);

    const lines: ReceiptLineInput[] = order.items.map((item) => ({
      name: [item.menuItem?.name, item.variantName].filter(Boolean).join(" "),
      quantity: item.quantity,
      unitPrice: str(D(item.unitPrice)),
      ...(D(item.discount).gt(0) ? { discount: str(D(item.discount)) } : {}),
      taxableValue: str(round2(D(item.total).minus(D(item.tax)))),
      taxRate: item.menuItem?.taxRate === null || item.menuItem?.taxRate === undefined
        ? undefined
        : `${str(round2(D(item.menuItem.taxRate)))}%`,
      ...(options.hsnSac ? { hsnSac: options.hsnSac } : {}),
      taxTotal: str(D(item.tax)),
      total: str(D(item.total)),
    }));

    const meta: ReceiptMeta = {
      interState: D(invoice.igst).gt(0),
      ...(order.table?.number ? { table: order.table.number } : {}),
      ...(order.createdBy?.name ? { cashier: order.createdBy.name } : {}),
      ...(order.customer?.name ? { customer: order.customer.name } : {}),
      ...(options.placeOfSupply ? { placeOfSupply: options.placeOfSupply } : {}),
      ...(options.hsnSac ? { hsnSac: options.hsnSac } : {}),
      ...(order.notes ? { notes: [order.notes] } : {}),
    };

    return {
      brandName: options.brandName?.trim() || DEFAULT_BRAND_NAME,
      ...(options.logoDataUrl ? { logoDataUrl: options.logoDataUrl } : {}),
      logoPath: options.logoPath?.trim() || DEFAULT_LOGO_PATH,
      invoiceNumber: invoice.invoiceNumber,
      issuedAt: invoice.createdAt.toISOString(),
      seller,
      ...(buyer ? { buyer } : {}),
      lines,
      totals: {
        subtotal: str(D(invoice.subtotal)),
        discount: str(D(order.discount)),
        taxableValue: str(round2(D(invoice.subtotal).minus(D(order.discount)))),
        gst: {
          cgst: str(D(invoice.cgst)),
          sgst: str(D(invoice.sgst)),
          igst: str(D(invoice.igst)),
        },
        taxTotal: str(D(order.tax)),
        serviceCharge: str(D(order.serviceCharge)),
        deliveryCharge: str(D(order.deliveryCharge)),
        grandTotal: str(D(invoice.total)),
        paid: str(round2(paid)),
        balance: str(round2(balance)),
      },
      ...(order.payments.length > 0
        ? { payment: { method: order.payments[0]?.method ?? "", ...(order.payments[0]?.reference ? { reference: order.payments[0].reference } : {}) } }
        : {}),
      meta,
      labels,
    };
  }
}
