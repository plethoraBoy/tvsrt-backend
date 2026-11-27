import { translate } from "../locale";
import { fail, ok, toFailure, type HardwareResult } from "../result";
import type {
  DeviceTransport,
  TransportAck,
  TransportCommand,
  TransportDevice,
  TransportDeviceStatus,
  TransportEvent,
} from "../transport";
import type { Unsubscribe } from "../types";

/** Merges several hardware transports and routes operations by device id. */
export class CompositeTransport implements DeviceTransport {
  readonly id = "composite";

  private readonly owners = new Map<string, DeviceTransport>();
  private listed = false;

  constructor(private readonly transports: readonly DeviceTransport[]) {}

  private async safeList(transport: DeviceTransport): Promise<HardwareResult<readonly TransportDevice[]>> {
    try {
      return await transport.listDevices();
    } catch (error) {
      return fail(toFailure(error, "TRANSPORT"));
    }
  }

  async listDevices(): Promise<HardwareResult<readonly TransportDevice[]>> {
    const results = await Promise.all(
      this.transports.map(async (transport) => ({ transport, result: await this.safeList(transport) })),
    );
    const devices: TransportDevice[] = [];
    this.owners.clear();
    for (const { transport, result } of results) {
      if (!result.ok) continue;
      for (const device of result.value) {
        const uniqueId = this.owners.has(device.id) ? `${device.id}#${devices.length}` : device.id;
        devices.push({ ...device, id: uniqueId });
        this.owners.set(uniqueId, transport);
      }
    }
    this.listed = true;
    return ok(devices);
  }

  private async findOwner(deviceId: string): Promise<HardwareResult<DeviceTransport>> {
    const known = this.owners.get(deviceId);
    if (known) return ok(known);
    if (!this.listed) {
      await this.listDevices();
      const afterDiscovery = this.owners.get(deviceId);
      if (afterDiscovery) return ok(afterDiscovery);
    }
    return fail({
      code: "NOT_FOUND",
      message: translate("en", "hardware.errors.unknownDevice", { deviceId }),
      deviceId
    });
  }

  private async route<T>(
    deviceId: string,
    action: (transport: DeviceTransport) => Promise<HardwareResult<T>>,
  ): Promise<HardwareResult<T>> {
    const owner = await this.findOwner(deviceId);
    if (!owner.ok) return fail(owner.error);
    try {
      return await action(owner.value);
    } catch (error) {
      return fail(toFailure(error, "TRANSPORT", { deviceId }));
    }
  }

  open(deviceId: string): Promise<HardwareResult<void>> {
    return this.route(deviceId, (transport) => transport.open(deviceId));
  }

  close(deviceId: string): Promise<HardwareResult<void>> {
    return this.route(deviceId, (transport) => transport.close(deviceId));
  }

  getStatus(deviceId: string): Promise<HardwareResult<TransportDeviceStatus>> {
    return this.route(deviceId, (transport) => transport.getStatus(deviceId));
  }

  send(deviceId: string, command: TransportCommand): Promise<HardwareResult<TransportAck>> {
    return this.route(deviceId, (transport) => transport.send(deviceId, command));
  }

  subscribe(listener: (event: TransportEvent) => void): Unsubscribe {
    const unsubscribes = this.transports.flatMap((transport) => {
      if (!transport.subscribe) return [];
      try {
        return [
          transport.subscribe((event) => {
            try {
              listener(event);
            } catch {
              // The shared adapter contains listener failures as well.
            }
          }),
        ];
      } catch {
        return [];
      }
    });
    return () => {
      for (const unsubscribe of unsubscribes) {
        try {
          unsubscribe();
        } catch {
          // Best-effort teardown.
        }
      }
    };
  }
}
