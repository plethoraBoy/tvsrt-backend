import { translate } from "../locale";
import { HARDWARE_ERROR_CODES, fail, failure, ok, toFailure, type HardwareFailure, type HardwareResult } from "../result";
import type {
  DeviceTransport,
  TransportAck,
  TransportCommand,
  TransportDevice,
  TransportDeviceStatus,
  TransportEvent,
} from "../transport";
import type { DeviceState, ScanSource, ScanSymbology, Unsubscribe } from "../types";

/** Structural preload bridge; no Electron types or runtime dependency needed. */
export interface ElectronIpcBridge {
  invoke(channel: string, payload?: unknown): Promise<unknown>;
  on?(event: string, listener: (payload: unknown) => void): Unsubscribe | void;
}

export const HARDWARE_IPC_CHANNELS = {
  listDevices: "hardware:listDevices",
  open: "hardware:open",
  close: "hardware:close",
  getStatus: "hardware:getStatus",
  send: "hardware:send",
  event: "hardware:event",
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readFailure(value: unknown): HardwareFailure {
  if (isRecord(value)) {
    const message =
      typeof value.message === "string" ? value.message : translate("en", "hardware.errors.ipcOperationFailed");
    const code = value.code;
    if (typeof code === "string" && HARDWARE_ERROR_CODES.some((candidate) => candidate === code)) {
      return { code: code as HardwareFailure["code"], message };
    }
  }
  return toFailure(value, "TRANSPORT");
}

/** Accepts either `{ok:true,value}` from preload scripts or a bare payload. */
export function normalizeIpcResult<T>(raw: unknown): HardwareResult<T> {
  if (isRecord(raw) && raw.ok === false) return fail(readFailure(raw.error));
  if (isRecord(raw) && raw.ok === true) return ok((raw.value ?? raw.data) as T);
  return ok(raw as T);
}

const SCAN_SYMBOLOGIES: readonly ScanSymbology[] = [
  "CODE128", "CODE39", "EAN13", "EAN8", "UPC_A", "QR", "PDF417", "UNKNOWN",
];
const SCAN_SOURCES: readonly ScanSource[] = ["keyboard-wedge", "hid", "native", "ipc", "network"];
const DEVICE_STATES: readonly DeviceState[] = ["disconnected", "connecting", "ready", "busy", "error", "unavailable"];

export function normalizeTransportEvent(raw: unknown): TransportEvent | undefined {
  if (!isRecord(raw) || typeof raw.type !== "string" || typeof raw.deviceId !== "string") return undefined;
  const deviceId = raw.deviceId;
  if (raw.type === "scan" && typeof raw.code === "string") {
    return {
      type: "scan",
      deviceId,
      code: raw.code,
      ...(typeof raw.symbology === "string" && SCAN_SYMBOLOGIES.some((value) => value === raw.symbology)
        ? { symbology: raw.symbology as ScanSymbology }
        : {}),
      ...(typeof raw.source === "string" && SCAN_SOURCES.some((value) => value === raw.source)
        ? { source: raw.source as ScanSource }
        : {}),
    };
  }
  if (raw.type === "status" && typeof raw.state === "string" && DEVICE_STATES.some((value) => value === raw.state)) {
    return { type: "status", deviceId, state: raw.state as DeviceState };
  }
  if (raw.type === "drawer") return { type: "drawer", deviceId };
  if (raw.type === "error" && typeof raw.message === "string") {
    return { type: "error", deviceId, message: raw.message, ...(typeof raw.code === "string" ? { code: raw.code } : {}) };
  }
  return undefined;
}

export class ElectronIpcTransport implements DeviceTransport {
  readonly id = "electron-ipc";
  readonly platform = "electron" as const;

  constructor(private readonly bridge?: ElectronIpcBridge) {}

  private async invoke<T>(channel: string, payload?: unknown): Promise<HardwareResult<T>> {
    if (!this.bridge) return fail(failure("UNSUPPORTED", translate("en", "hardware.errors.ipcBridgeUnavailable")));
    try {
      return normalizeIpcResult<T>(await this.bridge.invoke(channel, payload));
    } catch (error) {
      return fail(toFailure(error, "TRANSPORT"));
    }
  }

  listDevices(): Promise<HardwareResult<readonly TransportDevice[]>> {
    return this.invoke(HARDWARE_IPC_CHANNELS.listDevices);
  }

  open(deviceId: string): Promise<HardwareResult<void>> {
    return this.invoke(HARDWARE_IPC_CHANNELS.open, { deviceId });
  }

  close(deviceId: string): Promise<HardwareResult<void>> {
    return this.invoke(HARDWARE_IPC_CHANNELS.close, { deviceId });
  }

  getStatus(deviceId: string): Promise<HardwareResult<TransportDeviceStatus>> {
    return this.invoke(HARDWARE_IPC_CHANNELS.getStatus, { deviceId });
  }

  send(deviceId: string, command: TransportCommand): Promise<HardwareResult<TransportAck>> {
    return this.invoke(HARDWARE_IPC_CHANNELS.send, { deviceId, command });
  }

  subscribe(listener: (event: TransportEvent) => void): Unsubscribe {
    if (!this.bridge?.on) return () => undefined;
    try {
      const unsubscribe = this.bridge.on(HARDWARE_IPC_CHANNELS.event, (payload) => {
        const event = normalizeTransportEvent(payload);
        if (!event) return;
        try {
          listener(event);
        } catch {
          // Shared adapter also isolates listener failures.
        }
      });
      return typeof unsubscribe === "function" ? unsubscribe : () => undefined;
    } catch {
      return () => undefined;
    }
  }
}
