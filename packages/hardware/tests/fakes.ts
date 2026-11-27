import { fail, failure, ok, type HardwareResult } from "../src/result";
import type {
  DeviceTransport,
  TransportAck,
  TransportCommand,
  TransportDevice,
  TransportDeviceStatus,
  TransportEvent,
} from "../src/transport";
import type { Unsubscribe } from "../src/types";

export const ALL_DEVICES: readonly TransportDevice[] = [
  { id: "receipt-1", name: "Receipt printer", kind: "receipt-printer", connection: "usb" },
  { id: "kitchen-1", name: "Kitchen printer", kind: "kitchen-printer", connection: "network" },
  { id: "scanner-1", name: "Scanner", kind: "scanner", connection: "wedge" },
  { id: "drawer-1", name: "Cash drawer", kind: "cash-drawer", connection: "usb" },
  { id: "display-1", name: "Customer display", kind: "customer-display", connection: "network" },
];

export interface RecordedCommand {
  readonly deviceId: string;
  readonly command: TransportCommand;
}

export class FakeTransport implements DeviceTransport {
  readonly id = "fake-transport";

  readonly opened = new Set<string>();
  readonly commands: RecordedCommand[] = [];

  failOpen = false;
  failSend = false;
  reportedState: TransportDeviceStatus["state"] = "ready";

  private listener: ((event: TransportEvent) => void) | undefined;

  constructor(readonly devices: readonly TransportDevice[] = ALL_DEVICES) {}

  async listDevices(): Promise<HardwareResult<readonly TransportDevice[]>> {
    return ok([...this.devices]);
  }

  async open(deviceId: string): Promise<HardwareResult<void>> {
    if (this.failOpen) return fail(failure("PERMISSION_DENIED", "Access denied", { deviceId }));
    this.opened.add(deviceId);
    return ok(undefined);
  }

  async close(deviceId: string): Promise<HardwareResult<void>> {
    this.opened.delete(deviceId);
    return ok(undefined);
  }

  async getStatus(deviceId: string): Promise<HardwareResult<TransportDeviceStatus>> {
    return ok({ state: this.opened.has(deviceId) ? this.reportedState : "disconnected" });
  }

  async send(deviceId: string, command: TransportCommand): Promise<HardwareResult<TransportAck>> {
    this.commands.push({ deviceId, command });
    if (this.failSend) return fail(failure("TRANSPORT", "Transport write failed", { deviceId }));
    return ok({ bytesWritten: command.type === "print" ? command.bytes.length : 0, jobId: "fake-job" });
  }

  subscribe(listener: (event: TransportEvent) => void): Unsubscribe {
    this.listener = listener;
    return () => {
      if (this.listener === listener) this.listener = undefined;
    };
  }

  emit(event: TransportEvent): void {
    this.listener?.(event);
  }
}

/** Simulates a transport whose platform API throws instead of returning a result. */
export class ThrowingTransport extends FakeTransport {
  async listDevices(): Promise<HardwareResult<readonly TransportDevice[]>> {
    throw new Error("navigator.usb exploded");
  }

  async open(deviceId: string): Promise<HardwareResult<void>> {
    throw new Error(`could not open ${deviceId}`);
  }
}
