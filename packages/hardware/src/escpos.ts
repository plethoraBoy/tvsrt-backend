import { brandConfig } from "@restaurant-pos/brand";
import {
  DEFAULT_TAMIL_CAPABILITY,
  type KitchenTicketRequest,
  type PaperWidth,
  type PrintResult,
  type ReceiptLine,
  type ReceiptRequest,
  type TamilFallback,
} from "./types";
import { resolveLocale, translate } from "./locale";

export const ESC = 0x1b;
export const GS = 0x1d;

/** Canonical restaurant name from the shared brand config. */
export const DEFAULT_RESTAURANT_NAME = brandConfig.restaurantName;

/** Receipt request with optional per-print branding (backward compatible). */
export interface BrandedReceiptRequest extends ReceiptRequest {
  /** Restaurant name printed as the receipt header. Defaults to `Sky View`. */
  readonly restaurantName?: string;
}

/** Kitchen ticket request with optional per-print branding (backward compatible). */
export interface BrandedKitchenTicketRequest extends KitchenTicketRequest {
  /** Restaurant name printed above the kitchen ticket title. */
  readonly restaurantName?: string;
}

function resolveRestaurantName(request: { readonly restaurantName?: string }): string {
  const name = request.restaurantName?.trim();
  return name && name.length > 0 ? name : DEFAULT_RESTAURANT_NAME;
}

/** Character columns for the two supported paper widths (ESC/POS font A). */
export const RECEIPT_COLUMNS: Readonly<Record<PaperWidth, number>> = {
  "58mm": 32,
  "80mm": 48,
};

const TAMIL_CODEPOINTS = /[\u0B80-\u0BFF]/u;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: false });

export interface TamilBuildOptions {
  /** `unicode` keeps original text; `transliterate` uses the supplied function. */
  readonly mode?: "unicode" | "transliterate";
  readonly transliterate?: (text: string) => string;
}

export interface ReceiptBuildOptions {
  readonly tamil?: TamilBuildOptions;
  readonly cutAfterPrint?: boolean;
}

export interface PreparedDocument {
  readonly text: string;
  readonly width: PaperWidth;
  readonly columns: number;
  readonly tamilFallback: TamilFallback;
}

export interface EscPosDocument extends PreparedDocument {
  readonly bytes: Uint8Array;
}

interface TamilScan {
  containsTamil: boolean;
  appliedTo: string[];
}

export function columnsFor(width: PaperWidth): number {
  return RECEIPT_COLUMNS[width] ?? RECEIPT_COLUMNS["80mm"];
}

function displayLength(value: string): number {
  return Array.from(value).length;
}

function truncate(value: string, columns: number): string {
  const chars = Array.from(value.replace(/\r?\n/g, " "));
  if (chars.length <= columns) return chars.join("");
  if (columns <= 1) return columns === 1 ? "." : "";
  return `${chars.slice(0, columns - 1).join("")}.`;
}

/** Pad using code points rather than UTF-16 units so Tamil text stays aligned. */
export function padRight(value: string, columns: number): string {
  const length = displayLength(value);
  return length >= columns ? value : `${value}${" ".repeat(columns - length)}`;
}

export function formatMoneyMinor(minor: number): string {
  const safe = Number.isFinite(minor) ? Math.trunc(minor) : 0;
  const sign = safe < 0 ? "-" : "";
  const absolute = Math.abs(safe);
  return `${sign}₹${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

export function encodeText(value: string): Uint8Array {
  return encoder.encode(value);
}

export function decodeBytes(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

export function bytesToHex(bytes: Uint8Array): string {
  let result = "";
  for (const byte of bytes) result += byte.toString(16).padStart(2, "0");
  return result;
}

/** Formats plain text receipts; shared by ESC/POS, HTML and IPC renderers. */
export class ReceiptTextFormatter {
  readonly columns: number;

  constructor(readonly width: PaperWidth) {
    this.columns = columnsFor(width);
  }

  center(value: string): string {
    const text = truncate(value, this.columns);
    const padding = Math.max(0, Math.floor((this.columns - displayLength(text)) / 2));
    return `${" ".repeat(padding)}${text}`;
  }

  line(label: string, amount?: string): string {
    const amountText = amount === undefined ? "" : truncate(amount, Math.max(1, this.columns - 2));
    const labelColumns = Math.max(1, this.columns - amountText.length - (amountText ? 1 : 0));
    const labelText = truncate(label, labelColumns);
    if (!amountText) return padRight(labelText, this.columns);
    const left = padRight(labelText, this.columns - amountText.length);
    return `${left}${amountText}`;
  }

  divider(character = "-"): string {
    return character.repeat(this.columns);
  }

  formatReceipt(request: BrandedReceiptRequest): string {
    const locale = resolveLocale(request.locale);
    const rows: string[] = [
      this.center(resolveRestaurantName(request)),
      this.divider(),
      this.line(translate(locale, "hardware.receipt.order", { number: request.orderNumber })),
      this.divider(),
    ];
    for (const line of request.lines) {
      const label = line.quantity ? `${line.quantity}x ${line.label}` : line.label;
      rows.push(this.line(label, line.amountMinor === undefined ? undefined : formatMoneyMinor(line.amountMinor)));
    }
    rows.push(
      this.divider(),
      this.line(translate(locale, "hardware.receipt.subtotal"), formatMoneyMinor(request.subtotalMinor)),
      this.line(translate(locale, "hardware.receipt.tax"), formatMoneyMinor(request.taxMinor)),
      this.line(translate(locale, "hardware.receipt.total"), formatMoneyMinor(request.totalMinor)),
    );
    if (request.footer) rows.push(this.center(request.footer));
    return `${rows.join("\n")}\n`;
  }

  formatKitchenTicket(request: BrandedKitchenTicketRequest): string {
    const locale = resolveLocale(request.locale);
    const rows: string[] = [
      this.center(resolveRestaurantName(request)),
      this.center(translate(locale, "hardware.kitchen.title")),
      this.line(translate(locale, "hardware.receipt.order", { number: request.orderNumber })),
      this.line(translate(locale, "hardware.kitchen.station", { station: request.station })),
      this.divider(),
    ];
    for (const item of request.items) {
      const label = item.quantity ? `${item.quantity}x ${item.label}` : item.label;
      rows.push(this.line(label));
    }
    if (request.notes) rows.push(this.divider(), this.line(request.notes));
    return `${rows.join("\n")}\n`;
  }
}

export function formatReceiptText(request: BrandedReceiptRequest): string {
  return new ReceiptTextFormatter(request.width).formatReceipt(request);
}

export function formatKitchenTicketText(request: BrandedKitchenTicketRequest): string {
  return new ReceiptTextFormatter(request.width).formatKitchenTicket(request);
}

function inspectTamil(value: string, path: string, options: TamilBuildOptions | undefined, scan: TamilScan): string {
  if (!TAMIL_CODEPOINTS.test(value)) return value;
  scan.containsTamil = true;
  if (typeof options?.transliterate !== "function") return value;
  try {
    const converted = options.transliterate(value);
    if (typeof converted === "string" && converted !== value) {
      scan.appliedTo.push(path);
      return converted;
    }
  } catch {
    // A failing caller fallback must not break printing: keep UTF-8 bytes.
  }
  return value;
}

function toFallback(scan: TamilScan, options: TamilBuildOptions | undefined): TamilFallback {
  if (scan.appliedTo.length > 0) {
    return {
      embeddedFont: false,
      fallback: "caller-transliteration",
      requiresExternalFont: false,
      containsTamil: scan.containsTamil,
      appliedTo: [...scan.appliedTo],
      note: translate("en", "hardware.tamil.transliteratedNote"),
    };
  }
  const strategy =
    options?.mode === "unicode" && scan.containsTamil ? "unicode-passthrough" : "external-font-required";
  return {
    embeddedFont: false,
    fallback: strategy,
    requiresExternalFont: true,
    containsTamil: scan.containsTamil,
    appliedTo: [],
    note: DEFAULT_TAMIL_CAPABILITY.note,
  };
}

function prepareLines(lines: readonly ReceiptLine[], options: TamilBuildOptions | undefined, scan: TamilScan, key: string): ReceiptLine[] {
  return lines.map((line, index) => ({
    ...line,
    label: inspectTamil(line.label, `${key}[${index}].label`, options, scan),
  }));
}

export function prepareReceipt(request: BrandedReceiptRequest, options: ReceiptBuildOptions = {}): PreparedDocument {
  const scan: TamilScan = { containsTamil: false, appliedTo: [] };
  const tamil =
    options.tamil ??
    (request.transliterateTamil
      ? { mode: "transliterate" as const, transliterate: request.transliterateTamil }
      : undefined);
  const prepared: BrandedReceiptRequest = {
    ...request,
    orderNumber: inspectTamil(request.orderNumber, "orderNumber", tamil, scan),
    lines: prepareLines(request.lines, tamil, scan, "lines"),
    ...(request.footer === undefined
      ? {}
      : { footer: inspectTamil(request.footer, "footer", tamil, scan) }),
  };
  const formatter = new ReceiptTextFormatter(request.width);
  return {
    text: formatter.formatReceipt(prepared),
    width: request.width,
    columns: formatter.columns,
    tamilFallback: toFallback(scan, tamil),
  };
}

export function prepareKitchenTicket(request: BrandedKitchenTicketRequest, options: ReceiptBuildOptions = {}): PreparedDocument {
  const scan: TamilScan = { containsTamil: false, appliedTo: [] };
  const tamil =
    options.tamil ??
    (request.transliterateTamil
      ? { mode: "transliterate" as const, transliterate: request.transliterateTamil }
      : undefined);
  const prepared: BrandedKitchenTicketRequest = {
    ...request,
    orderNumber: inspectTamil(request.orderNumber, "orderNumber", tamil, scan),
    station: inspectTamil(request.station, "station", tamil, scan),
    items: prepareLines(request.items, tamil, scan, "items"),
    ...(request.notes === undefined ? {} : { notes: inspectTamil(request.notes, "notes", tamil, scan) }),
  };
  const formatter = new ReceiptTextFormatter(request.width);
  return {
    text: formatter.formatKitchenTicket(prepared),
    width: request.width,
    columns: formatter.columns,
    tamilFallback: toFallback(scan, tamil),
  };
}

function clamp(value: number, minimum: number, maximum: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(value)));
}

/** Small ESC/POS command builder; all output is UTF-8 and font-agnostic. */
export class EscPosBuilder {
  private readonly chunks: Uint8Array[] = [];

  constructor(readonly width: PaperWidth = "80mm") {
    this.init();
  }

  private push(bytes: readonly number[] | Uint8Array): this {
    this.chunks.push(Uint8Array.from(bytes));
    return this;
  }

  init(): this {
    return this.push([ESC, 0x40]);
  }

  align(position: "left" | "center" | "right"): this {
    const value = position === "left" ? 0 : position === "center" ? 1 : 2;
    return this.push([ESC, 0x61, value]);
  }

  bold(enabled: boolean): this {
    return this.push([ESC, 0x45, enabled ? 1 : 0]);
  }

  text(value: string): this {
    return this.push(encodeText(value));
  }

  line(value = ""): this {
    return this.text(`${value}\n`);
  }

  feed(lines = 1): this {
    return this.push([ESC, 0x64, clamp(lines, 0, 255, 1)]);
  }

  cut(partial = true): this {
    return this.push([GS, 0x56, partial ? 1 : 0, 0]);
  }

  openDrawer(pulseMs = 100): this {
    return this.push(drawerPulseBytes(pulseMs));
  }

  raw(bytes: Uint8Array): this {
    return this.push(bytes);
  }

  build(): Uint8Array {
    const length = this.chunks.reduce((total, chunk) => total + chunk.length, 0);
    const result = new Uint8Array(length);
    let offset = 0;
    for (const chunk of this.chunks) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    return result;
  }
}

/**
 * ESC p 0 t1 t2: t1 (on) and t2 (off) are in 2ms units. Splitting the
 * requested duration evenly keeps the drawer within common printer limits.
 */
export function drawerPulseBytes(pulseMs = 100): Uint8Array {
  const units = clamp(Math.round(pulseMs / 4), 1, 255, 25);
  return Uint8Array.from([ESC, 0x70, 0, units, units]);
}

function finishDocument(prepared: PreparedDocument, builder: EscPosBuilder): EscPosDocument {
  return { ...prepared, bytes: builder.build() };
}

export function buildReceiptCommand(request: BrandedReceiptRequest, options: ReceiptBuildOptions = {}): EscPosDocument {
  const prepared = prepareReceipt(request, options);
  const builder = new EscPosBuilder(request.width);
  const copies = clamp(request.copies ?? 1, 1, 5, 1);
  for (let copy = 0; copy < copies; copy += 1) {
    if (copy > 0) builder.feed(3);
    builder.text(prepared.text);
  }
  if (options.cutAfterPrint !== false) builder.feed(3).cut();
  return finishDocument(prepared, builder);
}

export function buildKitchenTicketCommand(request: BrandedKitchenTicketRequest, options: ReceiptBuildOptions = {}): EscPosDocument {
  const prepared = prepareKitchenTicket(request, options);
  const builder = new EscPosBuilder(request.width);
  builder.text(prepared.text);
  if (options.cutAfterPrint !== false) builder.feed(3).cut();
  return finishDocument(prepared, builder);
}

/** Convenience for UI-only receipt previews (no printer required). */
export function previewReceipt(request: BrandedReceiptRequest): PrintResult {
  const document = buildReceiptCommand(request, { cutAfterPrint: false });
  return {
    jobId: "preview",
    bytesWritten: document.bytes.length,
    width: document.width,
    tamilFallback: document.tamilFallback,
  };
}
