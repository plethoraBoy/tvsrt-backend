import {
  buildKitchenTicketCommand,
  buildReceiptCommand,
  columnsFor,
  drawerPulseBytes,
  encodeText,
  type ReceiptBuildOptions,
} from "./escpos";
import { TypedEventEmitter } from "./events";
import { translate } from "./locale";
import { HARDWARE_ERROR_CODES, fail, failure, ok, toFailure, type HardwareErrorCode, type HardwareResult } from "./result";
import type {
  DeviceTransport,
  TransportAck,
  TransportCommand,
  TransportDevice,
  TransportEvent,
} from "./transport";
import {
  DEFAULT_TAMIL_CAPABILITY,
  type CustomerDisplayRequest,
  type DeviceDescriptor,
  type DeviceKind,
  type DeviceState,
  type DeviceStatus,
  type DisplayCapabilities,
  type DrawerCapabilities,
  type DrawerRequest,
  type HardwareAdapter,
  type HardwareEventMap,
  type HardwareEventListener,
  type HardwareEventName,
  type HardwareStatus,
  type KitchenTicketRequest,
  type PaperWidth,
  type Platform,
  type PrintResult,
  type PrinterCapabilities,
  type PrinterDeviceKind,
  type PrinterConnection,
  type ReceiptRequest,
  type ScanSource,
  type ScanSymbology,
  type ScannerCapabilities,
  type ScannerConfig,
  type TransportKind,
  type Unsubscribe,
} from "./types";

export interface TransportBackedAdapterOptions {
  readonly id: string;
  readonly platform: Platform;
  readonly transport: DeviceTransport;
  readonly defaultPaperWidth?: PaperWidth;
  readonly now?: () => Date;
}

function isPrinterConnection(connection: TransportKind): connection is PrinterConnection {
  return connection === "usb" || connection === "bluetooth" || connection === "network";
}

function printerCapabilities(
  kind: PrinterDeviceKind,
  connection: TransportKind,
  tamil = DEFAULT_TAMIL_CAPABILITY,
): PrinterCapabilities {
  return {
    kind,
    connections: isPrinterConnection(connection) ? [connection] : [],
    paperWidths: ["58mm", "80mm"],
    escPos: true,
    cutPaper: true,
    openDrawer: true,
    tamil,
  };
}

function scannerCapabilities(connection: TransportKind): ScannerCapabilities {
  const modes: ScanSource[] = ["keyboard-wedge", "hid"];
  if (connection === "native" || connection === "ipc") modes.push("native");
  const symbologies: ScanSymbology[] = ["CODE128", "EAN13", "QR"];
  return { kind: "scanner", connections: [connection], symbologies, modes };
}

function drawerCapabilities(connection: TransportKind): DrawerCapabilities {
  return {
    kind: "cash-drawer",
    connections: [connection],
    pulseMs: { min: 20, max: 1000 },
    hardwarePulse: true,
  };
}

function displayCapabilities(connection: TransportKind, width: PaperWidth): DisplayCapabilities {
  return { kind: "customer-display", connections: [connection], lines: 2, columns: columnsFor(width), encoding: "utf8" };
}

const STATE_RANK: Readonly<Record<DeviceState, number>> = {
  error: 5,
  unavailable: 4,
  busy: 3,
  connecting: 2,
  ready: 1,
  disconnected: 0,
};

/** Worst state wins; an empty fleet is reported as unavailable. */
export function aggregateDeviceState(states: readonly DeviceState[]): DeviceState {
  if (states.length === 0) return "unavailable";
  return states.reduce((worst, state) => (STATE_RANK[state] > STATE_RANK[worst] ? state : worst), "ready" as DeviceState);
}

function clampInteger(value: number, minimum: number, maximum: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(value)));
}

function asErrorCode(value: string | undefined): HardwareErrorCode {
  return value && HARDWARE_ERROR_CODES.some((code) => code === value) ? (value as HardwareErrorCode) : "TRANSPORT";
}

function codePointTruncate(value: string, columns: number): string {
  const chars = Array.from(value);
  return chars.length <= columns ? value : chars.slice(0, Math.max(0, columns)).join("");
}

/**
 * Platform-neutral adapter engine. Browser, Electron and Expo adapters only
 * provide a transport; all lifecycle, validation, events and error handling
 * live here so behaviour is identical across targets.
 */
export class TransportBackedAdapter implements HardwareAdapter {
  readonly id: string;
  readonly platform: Platform;

  private readonly emitter = new TypedEventEmitter<HardwareEventMap>();
  private readonly devices = new Map<string, DeviceDescriptor>();
  private readonly connectionState = new Map<string, DeviceState>();
  private readonly transport: DeviceTransport;
  private readonly defaultWidth: PaperWidth;
  private readonly now: () => Date;
  private unsubscribeTransport: Unsubscribe | undefined;
  private disposed = false;
  private jobCounter = 0;

  constructor(options: TransportBackedAdapterOptions) {
    this.id = options.id;
    this.platform = options.platform;
    this.transport = options.transport;
    this.defaultWidth = options.defaultPaperWidth ?? "80mm";
    this.now = options.now ?? (() => new Date());
    try {
      this.unsubscribeTransport = this.transport.subscribe?.((event) => this.handleTransportEvent(event));
    } catch {
      this.unsubscribeTransport = undefined;
    }
  }

  private timestamp(): string {
    try {
      return this.now().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }

  private ensureActive(): HardwareResult<void> {
    return this.disposed ? fail(failure("DISPOSED", translate("en", "hardware.errors.adapterDisposed"))) : ok(undefined);
  }

  private async guard<T>(operation: () => Promise<HardwareResult<T>>): Promise<HardwareResult<T>> {
    try {
      return await operation();
    } catch (error) {
      const errorFailure = toFailure(error, "UNKNOWN");
      this.emitter.emit("device:error", errorFailure);
      return fail(errorFailure);
    }
  }

  private handleTransportEvent(event: TransportEvent): void {
    try {
      if (event.type === "scan") {
        this.emitter.emit("scan", {
          deviceId: event.deviceId,
          code: event.code,
          symbology: event.symbology ?? "UNKNOWN",
          source: event.source ?? (this.platform === "electron" ? "ipc" : "native"),
          at: event.at ?? this.timestamp(),
        });
        return;
      }
      if (event.type === "status") {
        if (this.devices.has(event.deviceId)) this.connectionState.set(event.deviceId, event.state);
        return;
      }
      if (event.type === "drawer") {
        this.emitter.emit("drawer", { deviceId: event.deviceId, openedAt: event.at ?? this.timestamp() });
        return;
      }
      this.emitter.emit("device:error", {
        code: asErrorCode(event.code),
        message: event.message,
        ...(event.deviceId === undefined ? {} : { deviceId: event.deviceId }),
      });
    } catch {
      // Transport callbacks must never escape into native/browser code.
    }
  }

  private toDescriptor(device: TransportDevice): DeviceDescriptor {
    const base = {
      id: device.id,
      name: device.name ?? device.id,
      connection: device.connection,
      platform: this.platform,
      ...(device.address === undefined ? {} : { address: device.address }),
    };
    switch (device.kind) {
      case "receipt-printer":
        return {
          ...base,
          kind: "receipt-printer",
          capabilities:
            device.capabilities?.kind === "receipt-printer"
              ? device.capabilities
              : printerCapabilities("receipt-printer", device.connection),
        };
      case "kitchen-printer":
        return {
          ...base,
          kind: "kitchen-printer",
          capabilities:
            device.capabilities?.kind === "kitchen-printer"
              ? device.capabilities
              : printerCapabilities("kitchen-printer", device.connection),
        };
      case "scanner":
        return {
          ...base,
          kind: "scanner",
          capabilities:
            device.capabilities?.kind === "scanner" ? device.capabilities : scannerCapabilities(device.connection),
        };
      case "cash-drawer":
        return {
          ...base,
          kind: "cash-drawer",
          capabilities:
            device.capabilities?.kind === "cash-drawer" ? device.capabilities : drawerCapabilities(device.connection),
        };
      case "customer-display":
        return {
          ...base,
          kind: "customer-display",
          capabilities:
            device.capabilities?.kind === "customer-display"
              ? device.capabilities
              : displayCapabilities(device.connection, this.defaultWidth),
        };
    }
  }

  private statusFromStates(): HardwareStatus {
    const checkedAt = this.timestamp();
    const devices: DeviceStatus[] = [...this.devices.values()].map((device) => {
      const state = this.connectionState.get(device.id) ?? "disconnected";
      return { deviceId: device.id, kind: device.kind, state, connection: device.connection, lastCheckedAt: checkedAt };
    });
    return { overall: aggregateDeviceState(devices.map((device) => device.state)), devices, at: checkedAt };
  }

  private async buildStatus(): Promise<HardwareStatus> {
    const checkedAt = this.timestamp();
    const devices = await Promise.all(
      [...this.devices.values()].map(async (device): Promise<DeviceStatus> => {
        let state: DeviceState = this.connectionState.get(device.id) ?? "disconnected";
        let message: string | undefined;
        try {
          const result = await this.transport.getStatus(device.id);
          if (result.ok) {
            state = result.value.state;
            message = result.value.message;
          } else {
            state = "error";
            message = result.error.message;
          }
        } catch (error) {
          state = "error";
          message = toFailure(error).message;
        }
        this.connectionState.set(device.id, state);
        return {
          deviceId: device.id,
          kind: device.kind,
          state,
          connection: device.connection,
          lastCheckedAt: checkedAt,
          ...(message === undefined ? {} : { message }),
        };
      }),
    );
    return { overall: aggregateDeviceState(devices.map((device) => device.state)), devices, at: checkedAt };
  }

  private requireDevice(deviceId: string, kind?: DeviceKind): HardwareResult<DeviceDescriptor> {
    const active = this.ensureActive();
    if (!active.ok) return fail(active.error);
    const device = this.devices.get(deviceId);
    if (!device) return fail(failure("NOT_FOUND", translate("en", "hardware.errors.unknownDevice", { deviceId }), { deviceId }));
    if (kind !== undefined && device.kind !== kind) {
      return fail(
        failure("INVALID_ARGUMENT", translate("en", "hardware.errors.wrongDeviceKind", {
          deviceId,
          kind: device.kind,
          expectedKind: kind,
        }), {
          deviceId,
          kind,
        }),
      );
    }
    return ok(device);
  }

  private requireConnected<K extends DeviceKind>(
    deviceId: string,
    kind: K,
  ): HardwareResult<Extract<DeviceDescriptor, { kind: K }>> {
    const found = this.requireDevice(deviceId, kind);
    if (!found.ok) return fail(found.error);
    if (this.connectionState.get(deviceId) !== "ready") {
      return fail(failure("NOT_CONNECTED", translate("en", "hardware.errors.deviceNotConnected", { deviceId }), { deviceId, kind }));
    }
    return ok(found.value as Extract<DeviceDescriptor, { kind: K }>);
  }

  private async sendCommand(deviceId: string, command: TransportCommand): Promise<HardwareResult<TransportAck>> {
    const result = await this.transport.send(deviceId, command);
    if (!result.ok) this.emitter.emit("device:error", result.error);
    return result;
  }

  private tamilOptions(request: {
    readonly locale?: string;
    readonly transliterateTamil?: (text: string) => string;
  }): ReceiptBuildOptions | undefined {
    if (!request.transliterateTamil && request.locale !== "ta") return undefined;
    return {
      tamil: {
        ...(request.locale === "ta" ? { mode: "unicode" as const } : {}),
        ...(request.transliterateTamil ? { transliterate: request.transliterateTamil } : {}),
      },
    };
  }

  private nextJobId(): string {
    this.jobCounter += 1;
    return `job-${this.jobCounter}`;
  }

  discover(): Promise<HardwareResult<readonly DeviceDescriptor[]>> {
    return this.guard(async () => {
      const active = this.ensureActive();
      if (!active.ok) return fail(active.error);
      const listed = await this.transport.listDevices();
      if (!listed.ok) {
        this.emitter.emit("device:error", listed.error);
        return fail(listed.error);
      }
      const descriptors = listed.value.map((device) => this.toDescriptor(device));
      this.devices.clear();
      this.connectionState.clear();
      for (const descriptor of descriptors) {
        this.devices.set(descriptor.id, descriptor);
        this.connectionState.set(descriptor.id, "disconnected");
      }
      this.emitter.emit("device:discovered", { devices: descriptors });
      this.emitter.emit("status", this.statusFromStates());
      return ok(descriptors);
    });
  }

  getDevices(): readonly DeviceDescriptor[] {
    return [...this.devices.values()];
  }

  connect(deviceId: string): Promise<HardwareResult<void>> {
    return this.guard(async () => {
      const found = this.requireDevice(deviceId);
      if (!found.ok) return fail(found.error);
      if (this.connectionState.get(deviceId) === "ready") return ok(undefined);
      this.connectionState.set(deviceId, "connecting");
      const result = await this.transport.open(deviceId);
      if (!result.ok) {
        this.connectionState.set(deviceId, "error");
        this.emitter.emit("device:error", result.error);
        return fail(result.error);
      }
      this.connectionState.set(deviceId, "ready");
      this.emitter.emit("device:connected", { deviceId, kind: found.value.kind });
      this.emitter.emit("status", this.statusFromStates());
      return ok(undefined);
    });
  }

  disconnect(deviceId: string): Promise<HardwareResult<void>> {
    return this.guard(async () => {
      const found = this.requireDevice(deviceId);
      if (!found.ok) return fail(found.error);
      const result = await this.transport.close(deviceId);
      if (!result.ok) {
        this.emitter.emit("device:error", result.error);
        return fail(result.error);
      }
      this.connectionState.set(deviceId, "disconnected");
      this.emitter.emit("device:disconnected", { deviceId, kind: found.value.kind });
      this.emitter.emit("status", this.statusFromStates());
      return ok(undefined);
    });
  }

  getStatus(): Promise<HardwareResult<HardwareStatus>> {
    return this.guard(async () => {
      const active = this.ensureActive();
      if (!active.ok) return fail(active.error);
      const status = await this.buildStatus();
      this.emitter.emit("status", status);
      return ok(status);
    });
  }

  printReceipt(deviceId: string, request: ReceiptRequest): Promise<HardwareResult<PrintResult>> {
    return this.guard(async () => {
      const found = this.requireConnected(deviceId, "receipt-printer");
      if (!found.ok) return fail(found.error);
      if (!found.value.capabilities.paperWidths.includes(request.width)) {
        return fail(
          failure("INVALID_ARGUMENT", translate("en", "hardware.errors.unsupportedWidth", { width: request.width, deviceId }), { deviceId }),
        );
      }
      const document = buildReceiptCommand(request, this.tamilOptions(request));
      const sent = await this.sendCommand(deviceId, {
        type: "print",
        kind: "receipt-printer",
        width: request.width,
        bytes: document.bytes,
      });
      if (!sent.ok) return fail(sent.error);
      const result = {
        jobId: sent.value.jobId ?? this.nextJobId(),
        bytesWritten: sent.value.bytesWritten ?? document.bytes.length,
        width: request.width,
        tamilFallback: document.tamilFallback,
      };
      this.emitter.emit("print", { deviceId, kind: "receipt-printer", result });
      return ok(result);
    });
  }

  printKitchenTicket(deviceId: string, request: KitchenTicketRequest): Promise<HardwareResult<PrintResult>> {
    return this.guard(async () => {
      const found = this.requireConnected(deviceId, "kitchen-printer");
      if (!found.ok) return fail(found.error);
      if (!found.value.capabilities.paperWidths.includes(request.width)) {
        return fail(
          failure("INVALID_ARGUMENT", translate("en", "hardware.errors.unsupportedWidth", { width: request.width, deviceId }), { deviceId }),
        );
      }
      const document = buildKitchenTicketCommand(request, this.tamilOptions(request));
      const sent = await this.sendCommand(deviceId, {
        type: "print",
        kind: "kitchen-printer",
        width: request.width,
        bytes: document.bytes,
      });
      if (!sent.ok) return fail(sent.error);
      const result = {
        jobId: sent.value.jobId ?? this.nextJobId(),
        bytesWritten: sent.value.bytesWritten ?? document.bytes.length,
        width: request.width,
        tamilFallback: document.tamilFallback,
      };
      this.emitter.emit("print", { deviceId, kind: "kitchen-printer", result });
      return ok(result);
    });
  }

  openDrawer(deviceId: string, request: DrawerRequest = {}): Promise<HardwareResult<void>> {
    return this.guard(async () => {
      const found = this.requireConnected(deviceId, "cash-drawer");
      if (!found.ok) return fail(found.error);
      const { min, max } = found.value.capabilities.pulseMs;
      const pulseMs = clampInteger(request.pulseMs ?? 100, min, max, 100);
      const sent = await this.sendCommand(deviceId, {
        type: "drawer",
        pulseMs,
        bytes: drawerPulseBytes(pulseMs),
      });
      if (!sent.ok) return fail(sent.error);
      this.emitter.emit("drawer", { deviceId, openedAt: this.timestamp() });
      return ok(undefined);
    });
  }

  showOnCustomerDisplay(deviceId: string, request: CustomerDisplayRequest): Promise<HardwareResult<void>> {
    return this.guard(async () => {
      const found = this.requireConnected(deviceId, "customer-display");
      if (!found.ok) return fail(found.error);
      const { lines: maxLines, columns } = found.value.capabilities;
      const shown = request.lines.slice(0, maxLines).map((line) => codePointTruncate(line, columns));
      const sent = await this.sendCommand(deviceId, {
        type: "display",
        lines: shown,
        bytes: encodeText(`${shown.join("\n")}\n`),
      });
      if (!sent.ok) return fail(sent.error);
      this.emitter.emit("display", { deviceId, lines: shown, shownAt: this.timestamp() });
      return ok(undefined);
    });
  }

  startScanning(deviceId: string): Promise<HardwareResult<void>> {
    return this.guard(async () => {
      const found = this.requireConnected(deviceId, "scanner");
      if (!found.ok) return fail(found.error);
      const sent = await this.sendCommand(deviceId, { type: "scan.start" });
      return sent.ok ? ok(undefined) : fail(sent.error);
    });
  }

  stopScanning(deviceId: string): Promise<HardwareResult<void>> {
    return this.guard(async () => {
      const found = this.requireConnected(deviceId, "scanner");
      if (!found.ok) return fail(found.error);
      const sent = await this.sendCommand(deviceId, { type: "scan.stop" });
      return sent.ok ? ok(undefined) : fail(sent.error);
    });
  }

  configureScanner(deviceId: string, config: ScannerConfig): Promise<HardwareResult<void>> {
    return this.guard(async () => {
      const found = this.requireConnected(deviceId, "scanner");
      if (!found.ok) return fail(found.error);
      const sent = await this.sendCommand(deviceId, {
        type: "scan.configure",
        config: {
          enabled: config.enabled,
          minLength: clampInteger(config.minLength ?? 3, 1, 128, 3),
          maxLength: clampInteger(config.maxLength ?? 128, 1, 128, 128),
          interKeyDelayMs: clampInteger(config.interKeyDelayMs ?? 200, 10, 5000, 200),
        },
      });
      return sent.ok ? ok(undefined) : fail(sent.error);
    });
  }

  on<K extends HardwareEventName>(event: K, listener: HardwareEventListener<K>): Unsubscribe {
    return this.emitter.on(event, listener);
  }

  dispose(): Promise<HardwareResult<void>> {
    return this.guard(async () => {
      if (this.disposed) return ok(undefined);
      this.disposed = true;
      try {
        this.unsubscribeTransport?.();
      } catch {
        // Best-effort teardown.
      }
      await Promise.all(
        [...this.devices.keys()].map(async (deviceId) => {
          try {
            await this.transport.close(deviceId);
          } catch {
            // Best-effort teardown; dispose always resolves successfully.
          }
        }),
      );
      this.devices.clear();
      this.connectionState.clear();
      this.emitter.clear();
      return ok(undefined);
    });
  }
}
