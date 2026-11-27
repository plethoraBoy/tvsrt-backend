import { translate } from "../locale";
import { fail, failure, ok, toFailure, type HardwareResult } from "../result";
import type {
  DeviceTransport,
  TransportAck,
  TransportCommand,
  TransportDevice,
  TransportDeviceStatus,
  TransportEvent,
} from "../transport";
import type { Unsubscribe } from "../types";

/* ------------------------------- Web USB -------------------------------- */

export interface UsbEndpointLike {
  readonly endpointNumber: number;
  readonly direction: "in" | "out";
  readonly type: string;
}

export interface UsbAlternateLike {
  readonly interfaceClass: number;
  readonly endpoints: readonly UsbEndpointLike[];
}

export interface UsbInterfaceLike {
  readonly interfaceNumber: number;
  readonly alternates: readonly UsbAlternateLike[];
}

export interface UsbDeviceLike {
  readonly productName?: string;
  readonly serialNumber?: string;
  readonly opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration?(configurationValue: number): Promise<void>;
  claimInterface?(interfaceNumber: number): Promise<void>;
  transferOut(endpointNumber: number, data: Uint8Array): Promise<{ status?: string; bytesWritten?: number }>;
  readonly configuration?: { readonly configurationValue?: number; readonly interfaces: readonly UsbInterfaceLike[] };
}

export interface WebUsbApiLike {
  getDevices(): Promise<readonly UsbDeviceLike[]>;
  requestDevice?(options?: { filters?: readonly { classCode?: number }[] }): Promise<UsbDeviceLike>;
}

export interface WebUsbTransportOptions {
  readonly requestOnDiscover?: boolean;
}

const PRINTER_INTERFACE_CLASS = 0x07;

function isUsbPrinter(device: UsbDeviceLike): boolean {
  const interfaces = device.configuration?.interfaces;
  if (!interfaces || interfaces.length === 0) return true;
  return interfaces.some((entry) => entry.alternates.some((alternate) => alternate.interfaceClass === PRINTER_INTERFACE_CLASS));
}

function usbPrinterInterface(device: UsbDeviceLike): UsbInterfaceLike | undefined {
  return (
    device.configuration?.interfaces.find((entry) =>
      entry.alternates.some((alternate) => alternate.interfaceClass === PRINTER_INTERFACE_CLASS),
    ) ?? device.configuration?.interfaces[0]
  );
}

function usbOutEndpoint(entry: UsbInterfaceLike | undefined): number {
  const endpoint = entry?.alternates
    .flatMap((alternate) => alternate.endpoints)
    .find((candidate) => candidate.direction === "out");
  return endpoint?.endpointNumber ?? 1;
}

export class WebUsbPrinterTransport implements DeviceTransport {
  readonly id = "webusb";
  readonly platform = "browser" as const;

  private readonly handles = new Map<string, UsbDeviceLike>();
  private readonly endpoints = new Map<string, number>();

  constructor(
    private readonly api?: WebUsbApiLike,
    private readonly options: WebUsbTransportOptions = {},
  ) {}

  async listDevices(): Promise<HardwareResult<readonly TransportDevice[]>> {
    if (!this.api) return ok([]);
    try {
      let devices = (await this.api.getDevices()).filter(isUsbPrinter);
      if (devices.length === 0 && this.options.requestOnDiscover && this.api.requestDevice) {
        try {
          const requested = await this.api.requestDevice({ filters: [{ classCode: PRINTER_INTERFACE_CLASS }] });
          if (isUsbPrinter(requested)) devices = [requested];
        } catch (error) {
          return fail(toFailure(error, "PERMISSION_DENIED"));
        }
      }
      this.handles.clear();
      this.endpoints.clear();
      return ok(
        devices.map((device, index) => {
          const id = `usb:${device.serialNumber ?? device.productName ?? "printer"}:${index}`;
          this.handles.set(id, device);
          return {
            id,
            name: device.productName ?? translate("en", "hardware.printerNames.usb"),
            ...(device.serialNumber === undefined ? {} : { address: device.serialNumber }),
            kind: "receipt-printer" as const,
            connection: "usb" as const,
          };
        }),
      );
    } catch (error) {
      return fail(toFailure(error, "UNSUPPORTED"));
    }
  }

  async open(deviceId: string): Promise<HardwareResult<void>> {
    const device = this.handles.get(deviceId);
    if (!device) return fail(failure("NOT_CONNECTED", translate("en", "hardware.printerMessages.usbNotDiscovered"), { deviceId }));
    try {
      const config = device.configuration;
      if (device.selectConfiguration) await device.selectConfiguration(config?.configurationValue ?? 1);
      const selected = usbPrinterInterface(device);
      if (selected && device.claimInterface) await device.claimInterface(selected.interfaceNumber);
      this.endpoints.set(deviceId, usbOutEndpoint(selected));
      return ok(undefined);
    } catch (error) {
      return fail(toFailure(error, "TRANSPORT", { deviceId }));
    }
  }

  async close(deviceId: string): Promise<HardwareResult<void>> {
    const device = this.handles.get(deviceId);
    if (!device) return ok(undefined);
    try {
      await device.close();
      return ok(undefined);
    } catch (error) {
      return fail(toFailure(error, "TRANSPORT", { deviceId }));
    } finally {
      this.endpoints.delete(deviceId);
    }
  }

  async getStatus(deviceId: string): Promise<HardwareResult<TransportDeviceStatus>> {
    const device = this.handles.get(deviceId);
    if (!device) return fail(failure("NOT_FOUND", translate("en", "hardware.printerMessages.unknownUsbPrinter"), { deviceId }));
    return ok({ state: device.opened ? "ready" : "disconnected" });
  }

  async send(deviceId: string, command: TransportCommand): Promise<HardwareResult<TransportAck>> {
    if (command.type !== "print") {
      return fail(failure("UNSUPPORTED", translate("en", "hardware.printerMessages.usbPrintOnly"), { deviceId }));
    }
    const device = this.handles.get(deviceId);
    const endpoint = this.endpoints.get(deviceId);
    if (!device || endpoint === undefined) {
      return fail(failure("NOT_CONNECTED", translate("en", "hardware.printerMessages.usbNotOpen"), { deviceId }));
    }
    try {
      const result = await device.transferOut(endpoint, command.bytes);
      if (result.status && result.status !== "ok") {
        return fail(failure("TRANSPORT", translate("en", "hardware.printerMessages.usbTransferFailed", { status: String(result.status) }), { deviceId }));
      }
      return ok({ bytesWritten: result.bytesWritten ?? command.bytes.length });
    } catch (error) {
      return fail(toFailure(error, "TRANSPORT", { deviceId }));
    }
  }
}

/* ----------------------------- Web Bluetooth ---------------------------- */

export interface BluetoothGattCharacteristicLike {
  writeValueWithResponse?(value: Uint8Array): Promise<void>;
  writeValueWithoutResponse?(value: Uint8Array): Promise<void>;
}

export interface BluetoothGattServiceLike {
  getCharacteristic(uuid: string): Promise<BluetoothGattCharacteristicLike>;
}

export interface BluetoothGattServerLike {
  connect(): Promise<BluetoothGattServerLike>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<BluetoothGattServiceLike>;
}

export interface BluetoothDeviceLike {
  readonly id: string;
  readonly name?: string;
  readonly gatt?: BluetoothGattServerLike;
}

export interface WebBluetoothApiLike {
  getDevices?(): Promise<readonly BluetoothDeviceLike[]>;
  requestDevice?(options?: {
    filters?: readonly { services?: readonly string[] }[];
    optionalServices?: readonly string[];
  }): Promise<BluetoothDeviceLike>;
}

export interface WebBluetoothTransportOptions {
  readonly requestOnDiscover?: boolean;
  readonly serviceUuid?: string;
  readonly characteristicUuid?: string;
}

/** Widely used Nordic UART-style ESC/POS service; overridable per printer. */
export const PRINTER_SERVICE_UUID = "000018f0-0000-1000-8000-00805f9b34fb";
export const PRINTER_CHARACTERISTIC_UUID = "00002af1-0000-1000-8000-00805f9b34fb";

interface BluetoothHandle {
  readonly device: BluetoothDeviceLike;
  characteristic?: BluetoothGattCharacteristicLike;
}

export class WebBluetoothPrinterTransport implements DeviceTransport {
  readonly id = "webbluetooth";
  readonly platform = "browser" as const;

  private readonly handles = new Map<string, BluetoothHandle>();

  constructor(
    private readonly api?: WebBluetoothApiLike,
    private readonly options: WebBluetoothTransportOptions = {},
  ) {}

  async listDevices(): Promise<HardwareResult<readonly TransportDevice[]>> {
    if (!this.api) return ok([]);
    try {
      let devices = this.api.getDevices ? await this.api.getDevices() : [];
      if (devices.length === 0 && this.options.requestOnDiscover && this.api.requestDevice) {
        try {
          devices = [await this.api.requestDevice({ filters: [{ services: [this.serviceUuid] }] })];
        } catch (error) {
          return fail(toFailure(error, "PERMISSION_DENIED"));
        }
      }
      this.handles.clear();
      return ok(
        devices.map((device) => {
          const id = `bt:${device.id}`;
          this.handles.set(id, { device });
          return {
            id,
            name: device.name ?? translate("en", "hardware.printerNames.bluetooth"),
            kind: "receipt-printer" as const,
            connection: "bluetooth" as const,
          };
        }),
      );
    } catch (error) {
      return fail(toFailure(error, "UNSUPPORTED"));
    }
  }

  private get serviceUuid(): string {
    return this.options.serviceUuid ?? PRINTER_SERVICE_UUID;
  }

  private get characteristicUuid(): string {
    return this.options.characteristicUuid ?? PRINTER_CHARACTERISTIC_UUID;
  }

  async open(deviceId: string): Promise<HardwareResult<void>> {
    const handle = this.handles.get(deviceId);
    if (!handle) return fail(failure("NOT_CONNECTED", translate("en", "hardware.printerMessages.bluetoothNotDiscovered"), { deviceId }));
    if (!handle.device.gatt) return fail(failure("UNSUPPORTED", translate("en", "hardware.printerMessages.bluetoothGattUnavailable"), { deviceId }));
    try {
      const server = await handle.device.gatt.connect();
      const service = await server.getPrimaryService(this.serviceUuid);
      handle.characteristic = await service.getCharacteristic(this.characteristicUuid);
      return ok(undefined);
    } catch (error) {
      return fail(toFailure(error, "TRANSPORT", { deviceId }));
    }
  }

  async close(deviceId: string): Promise<HardwareResult<void>> {
    const handle = this.handles.get(deviceId);
    if (!handle) return ok(undefined);
    try {
      handle.device.gatt?.disconnect();
      delete handle.characteristic;
      return ok(undefined);
    } catch (error) {
      return fail(toFailure(error, "TRANSPORT", { deviceId }));
    }
  }

  async getStatus(deviceId: string): Promise<HardwareResult<TransportDeviceStatus>> {
    const handle = this.handles.get(deviceId);
    if (!handle) return fail(failure("NOT_FOUND", translate("en", "hardware.printerMessages.unknownBluetoothPrinter"), { deviceId }));
    return ok({ state: handle.characteristic ? "ready" : "disconnected" });
  }

  async send(deviceId: string, command: TransportCommand): Promise<HardwareResult<TransportAck>> {
    if (command.type !== "print") {
      return fail(failure("UNSUPPORTED", translate("en", "hardware.printerMessages.bluetoothPrintOnly"), { deviceId }));
    }
    const characteristic = this.handles.get(deviceId)?.characteristic;
    if (!characteristic) return fail(failure("NOT_CONNECTED", translate("en", "hardware.printerMessages.bluetoothNotOpen"), { deviceId }));
    try {
      const writer = characteristic.writeValueWithResponse ?? characteristic.writeValueWithoutResponse;
      if (!writer) return fail(failure("UNSUPPORTED", translate("en", "hardware.printerMessages.characteristicNotWritable"), { deviceId }));
      await writer.call(characteristic, command.bytes);
      return ok({ bytesWritten: command.bytes.length });
    } catch (error) {
      return fail(toFailure(error, "TRANSPORT", { deviceId }));
    }
  }
}

/* ---------------------------- WebSocket network -------------------------- */

export type WebSocketEventListener = (event: { data?: unknown }) => void;

export interface WebSocketLike {
  readonly readyState: number;
  send(data: Uint8Array): void;
  close(): void;
  addEventListener(type: "open" | "close" | "error" | "message", listener: WebSocketEventListener): void;
  removeEventListener?(type: "open" | "close" | "error" | "message", listener: WebSocketEventListener): void;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

export interface NetworkPrinterEndpoint {
  readonly id: string;
  readonly name?: string;
  readonly url: string;
}

export interface WebSocketPrinterTransportOptions {
  readonly factory?: WebSocketFactory;
  readonly endpoints?: readonly NetworkPrinterEndpoint[];
  readonly timeoutMs?: number;
}

export class WebSocketPrinterTransport implements DeviceTransport {
  readonly id = "websocket";
  readonly platform = "browser" as const;

  private readonly urls = new Map<string, string>();
  private readonly sockets = new Map<string, WebSocketLike>();

  constructor(private readonly options: WebSocketPrinterTransportOptions = {}) {}

  async listDevices(): Promise<HardwareResult<readonly TransportDevice[]>> {
    const devices: TransportDevice[] = [];
    this.urls.clear();
    for (const endpoint of this.options.endpoints ?? []) {
      if (!this.isSocketUrl(endpoint.url)) continue;
      const id = `net:${endpoint.id}`;
      this.urls.set(id, endpoint.url);
      devices.push({
        id,
        name: endpoint.name ?? `Network printer (${endpoint.url})`,
        address: endpoint.url,
        kind: "receipt-printer",
        connection: "network",
      });
    }
    return ok(devices);
  }

  private isSocketUrl(value: string): boolean {
    try {
      const url = new URL(value);
      return url.protocol === "ws:" || url.protocol === "wss:";
    } catch {
      return false;
    }
  }

  async open(deviceId: string): Promise<HardwareResult<void>> {
    const url = this.urls.get(deviceId);
    if (!url) return fail(failure("NOT_FOUND", translate("en", "hardware.printerMessages.unknownNetworkPrinter"), { deviceId }));
    const factory = this.options.factory;
    if (!factory) return fail(failure("UNSUPPORTED", translate("en", "hardware.printerMessages.webSocketUnavailable"), { deviceId }));

    let socket: WebSocketLike;
    try {
      socket = factory(url);
    } catch (error) {
      return fail(toFailure(error, "TRANSPORT", { deviceId }));
    }

    const result = await new Promise<HardwareResult<void>>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = (): void => {
        if (timer !== undefined) clearTimeout(timer);
        socket.removeEventListener?.("open", onOpen);
        socket.removeEventListener?.("error", onError);
      };
      const finish = (value: HardwareResult<void>): void => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };
      const onOpen = (): void => finish(ok(undefined));
      const onError = (): void =>
        finish(fail(failure("TRANSPORT", translate("en", "hardware.printerMessages.networkConnectFailed", { url }), { deviceId })));
      try {
        socket.addEventListener("open", onOpen);
        socket.addEventListener("error", onError);
        timer = setTimeout(
          () => finish(fail(failure("TIMEOUT", translate("en", "hardware.printerMessages.networkConnectTimeout", { url }), { deviceId }))),
          this.options.timeoutMs ?? 5000,
        );
        if (socket.readyState === 1) onOpen();
      } catch (error) {
        finish(fail(toFailure(error, "TRANSPORT", { deviceId })));
      }
    });

    if (!result.ok) {
      try {
        socket.close();
      } catch {
        // Ignore close errors on a failed connection attempt.
      }
      return result;
    }
    this.sockets.set(deviceId, socket);
    return result;
  }

  async close(deviceId: string): Promise<HardwareResult<void>> {
    const socket = this.sockets.get(deviceId);
    if (!socket) return ok(undefined);
    try {
      socket.close();
      return ok(undefined);
    } catch (error) {
      return fail(toFailure(error, "TRANSPORT", { deviceId }));
    } finally {
      this.sockets.delete(deviceId);
    }
  }

  async getStatus(deviceId: string): Promise<HardwareResult<TransportDeviceStatus>> {
    const socket = this.sockets.get(deviceId);
    if (!socket) return fail(failure("NOT_FOUND", translate("en", "hardware.printerMessages.unknownNetworkPrinter"), { deviceId }));
    const state = socket.readyState === 1 ? "ready" : socket.readyState === 0 ? "connecting" : "disconnected";
    return ok({ state });
  }

  async send(deviceId: string, command: TransportCommand): Promise<HardwareResult<TransportAck>> {
    if (!this.urls.has(deviceId)) return fail(failure("NOT_FOUND", translate("en", "hardware.printerMessages.unknownNetworkPrinter"), { deviceId }));
    if (command.type !== "print") {
      return fail(failure("UNSUPPORTED", translate("en", "hardware.printerMessages.networkPrintOnly"), { deviceId }));
    }
    const socket = this.sockets.get(deviceId);
    if (!socket || socket.readyState !== 1) {
      return fail(failure("NOT_CONNECTED", translate("en", "hardware.printerMessages.networkSocketNotOpen"), { deviceId }));
    }
    try {
      socket.send(command.bytes);
      return ok({ bytesWritten: command.bytes.length });
    } catch (error) {
      return fail(toFailure(error, "TRANSPORT", { deviceId }));
    }
  }

  subscribe(_listener: (event: TransportEvent) => void): Unsubscribe {
    return () => undefined;
  }
}
