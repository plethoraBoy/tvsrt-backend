import { describe, expect, it } from "vitest";
import { ElectronHardwareAdapter } from "../src/adapters/electron";
import { ExpoHardwareAdapter } from "../src/adapters/expo";
import { ExpoNativeTransport, type ExpoNativeHardwareModule } from "../src/transports/expo";
import { ElectronIpcTransport, HARDWARE_IPC_CHANNELS, type ElectronIpcBridge } from "../src/transports/ipc";
import type { KitchenTicketRequest } from "../src/types";

const TICKET: KitchenTicketRequest = {
  orderNumber: "K-9",
  width: "80mm",
  station: "MAIN",
  items: [{ label: "Dosa", quantity: 1, amountMinor: 12000 }],
};

describe("Electron IPC adapter", () => {
  it("discovers, prints and forwards typed IPC events", async () => {
    const channels: string[] = [];
    let eventListener: ((payload: unknown) => void) | undefined;
    const bridge: ElectronIpcBridge = {
      invoke: async (channel) => {
        channels.push(channel);
        if (channel === HARDWARE_IPC_CHANNELS.listDevices) {
          return { ok: true, value: [{ id: "ipc-kitchen", kind: "kitchen-printer", connection: "ipc" }] };
        }
        if (channel === HARDWARE_IPC_CHANNELS.send) return { ok: true, value: { jobId: "ipc-77", bytesWritten: 19 } };
        if (channel === HARDWARE_IPC_CHANNELS.getStatus) return { state: "ready" };
        return { ok: true, value: undefined };
      },
      on: (event, listener) => {
        if (event === HARDWARE_IPC_CHANNELS.event) eventListener = listener;
        return () => {
          eventListener = undefined;
        };
      },
    };
    const adapter = new ElectronHardwareAdapter({ bridge });
    const discovery = await adapter.discover();
    expect(discovery.ok).toBe(true);
    if (!discovery.ok) return;
    expect(discovery.value[0]?.platform).toBe("electron");
    const id = discovery.value[0]?.id ?? "";
    expect((await adapter.connect(id)).ok).toBe(true);

    const printed = await adapter.printKitchenTicket(id, TICKET);
    expect(printed.ok).toBe(true);
    if (printed.ok) expect(printed.value.jobId).toBe("ipc-77");
    expect(channels).toContain(HARDWARE_IPC_CHANNELS.send);

    const codes: string[] = [];
    adapter.on("scan", (event) => codes.push(`${event.code}:${event.symbology}:${event.source}`));
    eventListener?.({
      type: "scan",
      deviceId: "scanner-ipc",
      code: "EAN-1",
      symbology: "EAN13",
      source: "ipc",
    });
    expect(codes).toEqual(["EAN-1:EAN13:ipc"]);
  });

  it("turns IPC failures and thrown invokes into typed results", async () => {
    const failedTransport = new ElectronIpcTransport({
      invoke: async () => ({ ok: false, error: { code: "NOT_FOUND", message: "no device" } }),
    });
    const failed = await failedTransport.listDevices();
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error.code).toBe("NOT_FOUND");

    const throwingTransport = new ElectronIpcTransport({
      invoke: async () => {
        throw new Error("ipc bridge gone");
      },
    });
    const result = await throwingTransport.listDevices();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("TRANSPORT");

    // The facade stays usable: discovery is best-effort and later calls are typed.
    const adapter = new ElectronHardwareAdapter({ bridge: { invoke: async () => ({ ok: false, error: { code: "NOT_FOUND", message: "no device" } }) } });
    expect((await adapter.discover()).ok).toBe(true);
    const connection = await adapter.connect("missing");
    expect(connection.ok).toBe(false);
    if (!connection.ok) expect(connection.error.code).toBe("NOT_FOUND");
  });
});

describe("Expo native adapter", () => {
  it("drives drawers and forwards native scan events", async () => {
    let listener: ((payload: unknown) => void) | undefined;
    const sent: string[] = [];
    const nativeModule: ExpoNativeHardwareModule = {
      listDevices: async () => [
        { id: "native-drawer", kind: "cash-drawer", connection: "native" },
        { id: "native-scanner", kind: "scanner", connection: "native" },
      ],
      connect: async () => ({ ok: true, value: undefined }),
      disconnect: async () => ({ ok: true, value: undefined }),
      getStatus: async () => ({ state: "ready" }),
      send: async (_deviceId, command) => {
        sent.push(command.type);
        return { ok: true, value: {} };
      },
      addListener: (_eventName, callback) => {
        listener = callback;
        return { remove: () => undefined };
      },
    };
    const adapter = new ExpoHardwareAdapter({ nativeModule });
    const discovery = await adapter.discover();
    expect(discovery.ok).toBe(true);
    if (!discovery.ok) return;
    expect(discovery.value.map((device) => device.platform)).toEqual(["expo", "expo"]);
    expect((await adapter.connect("native-drawer")).ok).toBe(true);
    expect((await adapter.openDrawer("native-drawer")).ok).toBe(true);
    expect(sent).toContain("drawer");

    const codes: string[] = [];
    adapter.on("scan", (event) => codes.push(event.code));
    listener?.({ type: "scan", deviceId: "native-scanner", code: "NATIVE-1" });
    expect(codes).toEqual(["NATIVE-1"]);
  });

  it("reports missing native modules as typed unsupported failures", async () => {
    const direct = new ExpoNativeTransport();
    const result = await direct.listDevices();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("UNSUPPORTED");

    const adapter = new ExpoHardwareAdapter();
    const discovery = await adapter.discover();
    expect(discovery.ok).toBe(true);
    if (!discovery.ok) return;
    expect(discovery.value).toEqual([]);
    const connection = await adapter.connect("missing");
    expect(connection.ok).toBe(false);
    if (!connection.ok) expect(connection.error.code).toBe("NOT_FOUND");
  });
});
