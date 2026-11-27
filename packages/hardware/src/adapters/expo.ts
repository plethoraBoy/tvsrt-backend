import { TransportBackedAdapter } from "../adapter";
import type { DeviceTransport } from "../transport";
import type { PaperWidth } from "../types";
import { CompositeTransport } from "../transports/composite";
import { ExpoNativeTransport, type ExpoNativeHardwareModule } from "../transports/expo";

export interface ExpoHardwareAdapterOptions {
  readonly id?: string;
  /** `NativeModules.RestaurantPosHardware` (or a test double). */
  readonly nativeModule?: ExpoNativeHardwareModule;
  readonly eventName?: string;
  readonly paperWidth?: PaperWidth;
}

export function createExpoTransport(options: ExpoHardwareAdapterOptions = {}): DeviceTransport {
  return new ExpoNativeTransport(options.nativeModule, { eventName: options.eventName });
}

/** Expo/RN adapter backed by an injected native module. */
export class ExpoHardwareAdapter extends TransportBackedAdapter {
  constructor(options: ExpoHardwareAdapterOptions = {}) {
    super({
      id: options.id ?? "expo-hardware",
      platform: "expo",
      transport: new CompositeTransport([createExpoTransport(options)]),
      ...(options.paperWidth === undefined ? {} : { defaultPaperWidth: options.paperWidth }),
    });
  }
}
