import type { HardwareFailure, HardwareResult } from "./result";

/** Platforms that can host a hardware adapter. */
export type Platform = "browser" | "electron" | "expo";

/** All peripheral kinds supported by the shared abstraction. */
export type DeviceKind =
  | "receipt-printer"
  | "kitchen-printer"
  | "scanner"
  | "cash-drawer"
  | "customer-display";

export type PrinterDeviceKind = "receipt-printer" | "kitchen-printer";
export type PaperWidth = "58mm" | "80mm";

/** Connections a receipt/kitchen printer can reasonably advertise. */
export type PrinterConnection = "usb" | "bluetooth" | "network";

/** Superset used by all transports (Electron IPC, native modules, keyboard wedge, ...). */
export type TransportKind = PrinterConnection | "ipc" | "native" | "wedge" | "simulated";

export type DeviceState = "disconnected" | "connecting" | "ready" | "busy" | "error" | "unavailable";

export type ScanSymbology = "CODE128" | "CODE39" | "EAN13" | "EAN8" | "UPC_A" | "QR" | "PDF417" | "UNKNOWN";
export type ScanSource = "keyboard-wedge" | "hid" | "native" | "ipc" | "network";

/**
 * How Tamil text is handled by a printer. No adapter embeds a font: ESC/POS
 * built-in fonts do not contain Tamil glyphs, so a firmware font or a
 * caller-provided transliterator is always required.
 */
export type TamilFallbackStrategy = "external-font-required" | "unicode-passthrough" | "caller-transliteration";

export interface TamilTextCapability {
  /** Intentionally a literal: implementations must never claim font embedding. */
  readonly embeddedFont: false;
  readonly fallback: TamilFallbackStrategy;
  readonly requiresExternalFont: boolean;
  readonly note: string;
}

import { translate } from "./locale";

export const DEFAULT_TAMIL_CAPABILITY: TamilTextCapability = {
  embeddedFont: false,
  fallback: "external-font-required",
  requiresExternalFont: true,
  note: translate("en", "hardware.tamil.externalFontNote"),
};

export interface BaseDeviceCapabilities {
  readonly kind: DeviceKind;
  readonly connections: readonly TransportKind[];
}

export interface PrinterCapabilities extends BaseDeviceCapabilities {
  readonly kind: PrinterDeviceKind;
  readonly paperWidths: readonly PaperWidth[];
  readonly escPos: boolean;
  readonly cutPaper: boolean;
  readonly openDrawer: boolean;
  readonly tamil: TamilTextCapability;
}

export interface ScannerCapabilities extends BaseDeviceCapabilities {
  readonly kind: "scanner";
  readonly symbologies: readonly ScanSymbology[];
  readonly modes: readonly ScanSource[];
}

export interface DrawerCapabilities extends BaseDeviceCapabilities {
  readonly kind: "cash-drawer";
  readonly pulseMs: { readonly min: number; readonly max: number };
  readonly hardwarePulse: boolean;
}

export interface DisplayCapabilities extends BaseDeviceCapabilities {
  readonly kind: "customer-display";
  readonly lines: number;
  readonly columns: number;
  readonly encoding: "utf8" | "ascii";
}

export type DeviceCapabilities = PrinterCapabilities | ScannerCapabilities | DrawerCapabilities | DisplayCapabilities;

interface DescriptorBase {
  readonly id: string;
  readonly name: string;
  readonly connection: TransportKind;
  readonly address?: string;
  readonly platform: Platform;
}

/** Discriminated descriptor: knowing `kind` also narrows `capabilities`. */
export type DeviceDescriptor =
  | (DescriptorBase & { readonly kind: "receipt-printer"; readonly capabilities: PrinterCapabilities })
  | (DescriptorBase & { readonly kind: "kitchen-printer"; readonly capabilities: PrinterCapabilities })
  | (DescriptorBase & { readonly kind: "scanner"; readonly capabilities: ScannerCapabilities })
  | (DescriptorBase & { readonly kind: "cash-drawer"; readonly capabilities: DrawerCapabilities })
  | (DescriptorBase & { readonly kind: "customer-display"; readonly capabilities: DisplayCapabilities });

export interface DeviceStatus {
  readonly deviceId: string;
  readonly kind: DeviceKind;
  readonly state: DeviceState;
  readonly connection: TransportKind;
  readonly lastCheckedAt: string;
  readonly message?: string;
}

export interface HardwareStatus {
  readonly overall: DeviceState;
  readonly devices: readonly DeviceStatus[];
  readonly at: string;
}

export interface ReceiptLine {
  readonly label: string;
  readonly quantity?: number;
  readonly amountMinor?: number;
}

export interface ReceiptRequest {
  readonly orderNumber: string;
  readonly lines: readonly ReceiptLine[];
  readonly subtotalMinor: number;
  readonly taxMinor: number;
  readonly totalMinor: number;
  readonly width: PaperWidth;
  readonly footer?: string;
  readonly locale?: string;
  readonly copies?: number;
  /** Optional caller-supplied Tamil -> ASCII fallback; never synthesized here. */
  readonly transliterateTamil?: (text: string) => string;
}

export interface KitchenTicketRequest {
  readonly orderNumber: string;
  readonly station: string;
  readonly items: readonly ReceiptLine[];
  readonly width: PaperWidth;
  readonly notes?: string;
  readonly locale?: string;
  readonly transliterateTamil?: (text: string) => string;
}

export interface DrawerRequest {
  readonly pulseMs?: number;
}

export interface CustomerDisplayRequest {
  readonly lines: readonly string[];
}

export interface ScannerConfig {
  readonly enabled: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly interKeyDelayMs?: number;
}

/** Metadata always returned with a print job so callers can warn about Tamil. */
export interface TamilFallback extends TamilTextCapability {
  readonly containsTamil: boolean;
  readonly appliedTo: readonly string[];
}

export interface PrintResult {
  readonly jobId: string;
  readonly bytesWritten: number;
  readonly width: PaperWidth;
  readonly tamilFallback: TamilFallback;
}

export interface HardwareEventMap {
  status: HardwareStatus;
  "device:discovered": { readonly devices: readonly DeviceDescriptor[] };
  "device:connected": { readonly deviceId: string; readonly kind: DeviceKind };
  "device:disconnected": { readonly deviceId: string; readonly kind: DeviceKind; readonly reason?: string };
  "device:error": HardwareFailure;
  scan: {
    readonly deviceId: string;
    readonly code: string;
    readonly symbology: ScanSymbology;
    readonly source: ScanSource;
    readonly at: string;
  };
  print: { readonly deviceId: string; readonly kind: PrinterDeviceKind; readonly result: PrintResult };
  drawer: { readonly deviceId: string; readonly openedAt: string };
  display: { readonly deviceId: string; readonly lines: readonly string[]; readonly shownAt: string };
}

export type HardwareEventName = keyof HardwareEventMap;
export type HardwareEventListener<K extends HardwareEventName> = (payload: HardwareEventMap[K]) => void;
export type Unsubscribe = () => void;

/** Common lifecycle every device exposes, independent of platform. */
export interface HardwareDevice<D extends DeviceDescriptor = DeviceDescriptor> {
  readonly descriptor: D;
  connect(): Promise<HardwareResult<void>>;
  disconnect(): Promise<HardwareResult<void>>;
  status(): Promise<HardwareResult<DeviceStatus>>;
}

export interface ReceiptPrinterDevice extends HardwareDevice<Extract<DeviceDescriptor, { kind: "receipt-printer" }>> {
  print(request: ReceiptRequest): Promise<HardwareResult<PrintResult>>;
}

export interface KitchenPrinterDevice extends HardwareDevice<Extract<DeviceDescriptor, { kind: "kitchen-printer" }>> {
  print(request: KitchenTicketRequest): Promise<HardwareResult<PrintResult>>;
}

export interface ScannerDevice extends HardwareDevice<Extract<DeviceDescriptor, { kind: "scanner" }>> {
  start(): Promise<HardwareResult<void>>;
  stop(): Promise<HardwareResult<void>>;
  configure(config: ScannerConfig): Promise<HardwareResult<void>>;
}

export interface CashDrawerDevice extends HardwareDevice<Extract<DeviceDescriptor, { kind: "cash-drawer" }>> {
  open(request?: DrawerRequest): Promise<HardwareResult<void>>;
}

export interface CustomerDisplayDevice extends HardwareDevice<Extract<DeviceDescriptor, { kind: "customer-display" }>> {
  show(request: CustomerDisplayRequest): Promise<HardwareResult<void>>;
}

/**
 * Device-agnostic facade implemented by the browser, Electron and Expo
 * adapters. Every operation is a typed result; nothing throws to the caller.
 */
export interface HardwareAdapter {
  readonly id: string;
  readonly platform: Platform;

  discover(): Promise<HardwareResult<readonly DeviceDescriptor[]>>;
  getDevices(): readonly DeviceDescriptor[];
  connect(deviceId: string): Promise<HardwareResult<void>>;
  disconnect(deviceId: string): Promise<HardwareResult<void>>;
  getStatus(): Promise<HardwareResult<HardwareStatus>>;

  printReceipt(deviceId: string, request: ReceiptRequest): Promise<HardwareResult<PrintResult>>;
  printKitchenTicket(deviceId: string, request: KitchenTicketRequest): Promise<HardwareResult<PrintResult>>;
  openDrawer(deviceId: string, request?: DrawerRequest): Promise<HardwareResult<void>>;
  showOnCustomerDisplay(deviceId: string, request: CustomerDisplayRequest): Promise<HardwareResult<void>>;
  startScanning(deviceId: string): Promise<HardwareResult<void>>;
  stopScanning(deviceId: string): Promise<HardwareResult<void>>;
  configureScanner(deviceId: string, config: ScannerConfig): Promise<HardwareResult<void>>;

  on<K extends HardwareEventName>(event: K, listener: HardwareEventListener<K>): Unsubscribe;
  dispose(): Promise<HardwareResult<void>>;
}
