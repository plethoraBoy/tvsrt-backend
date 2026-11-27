import { translate } from "../locale";
import { fail, failure, toFailure, type HardwareResult } from "../result";
import type {
  DeviceTransport,
  TransportAck,
  TransportCommand,
  TransportDevice,
  TransportDeviceStatus,
  TransportEvent,
} from "../transport";
import type { Unsubscribe } from "../types";
import { normalizeIpcResult, normalizeTransportEvent } from "./ipc";

export interface ExpoNativeEventSubscription {
  remove(): void;
}

/** Structural shape of an Expo native module; fully injectable in tests. */
export interface ExpoNativeHardwareModule {
  listDevices?(): Promise<unknown>;
  connect?(deviceId: string): Promise<unknown>;
  disconnect?(deviceId: string): Promise<unknown>;
  getStatus?(deviceId: string): Promise<unknown>;
  send?(deviceId: string, command: TransportCommand): Promise<unknown>;
  addListener?(
    eventName: string,
    listener: (payload: unknown) => void,
  ): ExpoNativeEventSubscription | Unsubscribe | void;
}

export interface ExpoNativeTransportOptions {
  readonly eventName?: string;
}

export class ExpoNativeTransport implements DeviceTransport {
  readonly id = "expo-native";
  readonly platform = "expo" as const;

  constructor(
    private readonly nativeModule?: ExpoNativeHardwareModule,
    private readonly options: ExpoNativeTransportOptions = {},
  ) {}

  private unavailable(deviceId?: string): HardwareResult<never> {
    return fail(failure("UNSUPPORTED", translate("en", "hardware.errors.expoModuleUnavailable"), deviceId === undefined ? {} : { deviceId }));
  }

  private async call<T>(
    deviceId: string | undefined,
    method: (() => Promise<unknown> | undefined) | undefined,
  ): Promise<HardwareResult<T>> {
    if (!this.nativeModule || !method) return this.unavailable(deviceId);
    try {
      const pending = method();
      if (!pending) return this.unavailable(deviceId);
      return normalizeIpcResult<T>(await pending);
    } catch (error) {
      return fail(toFailure(error, "TRANSPORT", deviceId === undefined ? {} : { deviceId }));
    }
  }

  listDevices(): Promise<HardwareResult<readonly TransportDevice[]>> {
    return this.call<readonly TransportDevice[]>(undefined, () => this.nativeModule?.listDevices?.());
  }

  open(deviceId: string): Promise<HardwareResult<void>> {
    return this.call<void>(deviceId, () => this.nativeModule?.connect?.(deviceId));
  }

  close(deviceId: string): Promise<HardwareResult<void>> {
    return this.call<void>(deviceId, () => this.nativeModule?.disconnect?.(deviceId));
  }

  getStatus(deviceId: string): Promise<HardwareResult<TransportDeviceStatus>> {
    return this.call<TransportDeviceStatus>(deviceId, () => this.nativeModule?.getStatus?.(deviceId));
  }

  send(deviceId: string, command: TransportCommand): Promise<HardwareResult<TransportAck>> {
    return this.call<TransportAck>(deviceId, () => this.nativeModule?.send?.(deviceId, command));
  }

  subscribe(listener: (event: TransportEvent) => void): Unsubscribe {
    if (!this.nativeModule?.addListener) return () => undefined;
    try {
      const subscription = this.nativeModule.addListener(this.options.eventName ?? "onHardwareEvent", (payload) => {
        const event = normalizeTransportEvent(payload);
        if (!event) return;
        try {
          listener(event);
        } catch {
          // Listener errors are contained by the shared adapter.
        }
      });
      if (typeof subscription === "function") return subscription;
      if (subscription && typeof subscription === "object") {
        return () => {
          try {
            subscription.remove();
          } catch {
            // Best-effort teardown.
          }
        };
      }
      return () => undefined;
    } catch {
      return () => undefined;
    }
  }
}
