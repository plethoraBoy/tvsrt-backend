import { TransportBackedAdapter } from "../adapter";
import type { DeviceTransport } from "../transport";
import type { PaperWidth } from "../types";
import { CompositeTransport } from "../transports/composite";
import { ElectronIpcTransport, type ElectronIpcBridge } from "../transports/ipc";

export interface ElectronHardwareAdapterOptions {
  readonly id?: string;
  /** The preload bridge exposed on `window.electron` (injectable in tests). */
  readonly bridge?: ElectronIpcBridge;
  readonly paperWidth?: PaperWidth;
}

export function createElectronTransport(options: ElectronHardwareAdapterOptions = {}): DeviceTransport {
  return new ElectronIpcTransport(options.bridge);
}

/** Electron adapter: all device traffic goes through typed IPC channels. */
export class ElectronHardwareAdapter extends TransportBackedAdapter {
  constructor(options: ElectronHardwareAdapterOptions = {}) {
    super({
      id: options.id ?? "electron-hardware",
      platform: "electron",
      transport: new CompositeTransport([createElectronTransport(options)]),
      ...(options.paperWidth === undefined ? {} : { defaultPaperWidth: options.paperWidth }),
    });
  }
}
