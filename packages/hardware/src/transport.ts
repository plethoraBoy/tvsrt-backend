import type { HardwareResult } from "./result";
import type {
  DeviceKind,
  DeviceState,
  PaperWidth,
  Platform,
  PrinterDeviceKind,
  ScanSource,
  ScanSymbology,
  TransportKind,
  Unsubscribe,
} from "./types";
import type { DeviceCapabilities } from "./types";

/** A device as reported by a platform before the shared layer adds defaults. */
export interface TransportDevice {
  readonly id: string;
  readonly name?: string;
  readonly address?: string;
  readonly kind: DeviceKind;
  readonly connection: TransportKind;
  readonly capabilities?: DeviceCapabilities;
}

export interface TransportDeviceStatus {
  readonly state: DeviceState;
  readonly message?: string;
}

export interface TransportAck {
  readonly bytesWritten?: number;
  readonly jobId?: string;
  readonly message?: string;
}

export type TransportCommand =
  | {
      readonly type: "print";
      readonly kind: PrinterDeviceKind;
      readonly width: PaperWidth;
      readonly bytes: Uint8Array;
    }
  | { readonly type: "drawer"; readonly pulseMs: number; readonly bytes: Uint8Array }
  | { readonly type: "display"; readonly lines: readonly string[]; readonly bytes: Uint8Array }
  | { readonly type: "scan.start" }
  | { readonly type: "scan.stop" }
  | { readonly type: "scan.configure"; readonly config: { enabled: boolean; minLength: number; maxLength: number; interKeyDelayMs: number } };

export type TransportEvent =
  | {
      readonly type: "scan";
      readonly deviceId: string;
      readonly code: string;
      readonly symbology?: ScanSymbology;
      readonly source?: ScanSource;
      readonly at?: string;
    }
  | { readonly type: "status"; readonly deviceId: string; readonly state: DeviceState; readonly message?: string }
  | { readonly type: "drawer"; readonly deviceId: string; readonly at?: string }
  | { readonly type: "error"; readonly deviceId?: string; readonly code?: string; readonly message: string };

/**
 * The only contract platform adapters need to implement. It is intentionally
 * transport-shaped (bytes + commands) and fully injectable: tests never touch
 * real USB, Bluetooth, sockets, IPC or native modules.
 */
export interface DeviceTransport {
  readonly id: string;
  readonly platform?: Platform;
  listDevices(): Promise<HardwareResult<readonly TransportDevice[]>>;
  open(deviceId: string): Promise<HardwareResult<void>>;
  close(deviceId: string): Promise<HardwareResult<void>>;
  getStatus(deviceId: string): Promise<HardwareResult<TransportDeviceStatus>>;
  send(deviceId: string, command: TransportCommand): Promise<HardwareResult<TransportAck>>;
  subscribe?(listener: (event: TransportEvent) => void): Unsubscribe;
}
