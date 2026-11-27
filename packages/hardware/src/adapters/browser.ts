import { TransportBackedAdapter } from "../adapter";
import type { DeviceTransport } from "../transport";
import type { PaperWidth } from "../types";
import {
  WebBluetoothPrinterTransport,
  WebSocketPrinterTransport,
  WebUsbPrinterTransport,
  type NetworkPrinterEndpoint,
  type WebBluetoothApiLike,
  type WebSocketFactory,
  type WebUsbApiLike,
} from "../transports/browser";
import { CompositeTransport } from "../transports/composite";

export interface BrowserHardwareAdapterOptions {
  readonly id?: string;
  /** Injected `navigator.usb`; omit when Web USB is unavailable. */
  readonly usb?: WebUsbApiLike;
  /** Injected `navigator.bluetooth`; omit when Web Bluetooth is unavailable. */
  readonly bluetooth?: WebBluetoothApiLike;
  /** Injected WebSocket constructor/wrapper for network printers. */
  readonly webSocketFactory?: WebSocketFactory;
  readonly networkEndpoints?: readonly NetworkPrinterEndpoint[];
  /** Optional transport for browser-visible scanners, drawers and displays. */
  readonly peripherals?: DeviceTransport;
  readonly paperWidth?: PaperWidth;
  /** Only set for user-gesture flows; triggers a permission prompt. */
  readonly requestPermissionOnDiscover?: boolean;
  readonly networkTimeoutMs?: number;
}

export function createBrowserTransport(options: BrowserHardwareAdapterOptions = {}): DeviceTransport {
  return new CompositeTransport([
    new WebUsbPrinterTransport(options.usb, { requestOnDiscover: options.requestPermissionOnDiscover }),
    new WebBluetoothPrinterTransport(options.bluetooth, { requestOnDiscover: options.requestPermissionOnDiscover }),
    new WebSocketPrinterTransport({
      factory: options.webSocketFactory,
      endpoints: options.networkEndpoints,
      timeoutMs: options.networkTimeoutMs,
    }),
    ...(options.peripherals ? [options.peripherals] : []),
  ]);
}

/** Web USB / Web Bluetooth / WebSocket printer adapter plus optional peripherals. */
export class BrowserHardwareAdapter extends TransportBackedAdapter {
  constructor(options: BrowserHardwareAdapterOptions = {}) {
    super({
      id: options.id ?? "browser-hardware",
      platform: "browser",
      transport: createBrowserTransport(options),
      ...(options.paperWidth === undefined ? {} : { defaultPaperWidth: options.paperWidth }),
    });
  }
}
