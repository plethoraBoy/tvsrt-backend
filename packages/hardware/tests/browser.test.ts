import { describe, expect, it } from "vitest";
import { BrowserHardwareAdapter } from "../src/adapters/browser";
import { encodeText } from "../src/escpos";
import type { ReceiptRequest } from "../src/types";
import {
  WebBluetoothPrinterTransport,
  WebSocketPrinterTransport,
  WebUsbPrinterTransport,
  type BluetoothDeviceLike,
  type BluetoothGattCharacteristicLike,
  type BluetoothGattServerLike,
  type UsbDeviceLike,
  type WebSocketEventListener,
  type WebSocketLike,
} from "../src/transports/browser";
import type { TransportCommand } from "../src/transport";

const PRINT: TransportCommand = {
  type: "print",
  kind: "receipt-printer",
  width: "58mm",
  bytes: encodeText("hello"),
};

const RECEIPT: ReceiptRequest = {
  orderNumber: "B-1",
  width: "80mm",
  lines: [{ label: "Vada", quantity: 2, amountMinor: 4000 }],
  subtotalMinor: 4000,
  taxMinor: 0,
  totalMinor: 4000,
};

class FakeUsbDevice implements UsbDeviceLike {
  opened = false;
  selected: number | undefined;
  claimed: number | undefined;
  failWrite = false;
  readonly written: Array<{ endpoint: number; bytes: Uint8Array }> = [];
  readonly configuration = {
    configurationValue: 1,
    interfaces: [
      {
        interfaceNumber: 3,
        alternates: [
          { interfaceClass: 0x07, endpoints: [{ endpointNumber: 2, direction: "out" as const, type: "bulk" }] },
        ],
      },
    ],
  };

  async open(): Promise<void> {
    this.opened = true;
  }

  async close(): Promise<void> {
    this.opened = false;
  }

  async selectConfiguration(value: number): Promise<void> {
    this.selected = value;
  }

  async claimInterface(value: number): Promise<void> {
    this.claimed = value;
  }

  async transferOut(endpoint: number, data: Uint8Array): Promise<{ status: string; bytesWritten: number }> {
    if (this.failWrite) throw new Error("usb write failed");
    this.written.push({ endpoint, bytes: data });
    return { status: "ok", bytesWritten: data.length };
  }
}

class FakeBluetoothCharacteristic implements BluetoothGattCharacteristicLike {
  readonly written: Uint8Array[] = [];

  async writeValueWithResponse(value: Uint8Array): Promise<void> {
    this.written.push(value);
  }
}

class FakeWebSocket implements WebSocketLike {
  readyState = 0;
  readonly sent: Uint8Array[] = [];
  private readonly listeners = new Map<string, WebSocketEventListener[]>();

  addEventListener(type: "open" | "close" | "error" | "message", listener: WebSocketEventListener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  removeEventListener(type: "open" | "close" | "error" | "message", listener: WebSocketEventListener): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((entry) => entry !== listener));
  }

  open(): void {
    this.readyState = 1;
    for (const listener of this.listeners.get("open") ?? []) listener({});
  }

  fail(): void {
    for (const listener of this.listeners.get("error") ?? []) listener({});
  }

  send(data: Uint8Array): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
  }
}

describe("browser printer transports", () => {
  it("discovers, opens and prints over injected Web USB", async () => {
    const device = new FakeUsbDevice();
    const transport = new WebUsbPrinterTransport({ getDevices: async () => [device] });
    const discovery = await transport.listDevices();
    expect(discovery.ok).toBe(true);
    if (!discovery.ok) return;
    expect(discovery.value[0]?.connection).toBe("usb");
    const id = discovery.value[0]?.id ?? "";

    expect((await transport.open(id)).ok).toBe(true);
    expect(device.selected).toBe(1);
    expect(device.claimed).toBe(3);
    expect((await transport.send(id, PRINT)).ok).toBe(true);
    expect(device.written[0]?.endpoint).toBe(2);

    device.failWrite = true;
    const failed = await transport.send(id, PRINT);
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error.code).toBe("TRANSPORT");
  });

  it("discovers, opens and prints over injected Web Bluetooth", async () => {
    const characteristic = new FakeBluetoothCharacteristic();
    let serviceUuid = "";
    let characteristicUuid = "";
    let disconnected = false;
    const gatt: BluetoothGattServerLike = {
      connect: async () => gatt,
      disconnect: () => {
        disconnected = true;
      },
      getPrimaryService: async (uuid) => {
        serviceUuid = uuid;
        return {
          getCharacteristic: async (characteristicId) => {
            characteristicUuid = characteristicId;
            return characteristic;
          },
        };
      },
    };
    const device: BluetoothDeviceLike = { id: "ble-1", name: "BLE printer", gatt };
    const transport = new WebBluetoothPrinterTransport({ getDevices: async () => [device] });
    const discovery = await transport.listDevices();
    expect(discovery.ok).toBe(true);
    if (!discovery.ok) return;
    const id = discovery.value[0]?.id ?? "";

    expect((await transport.open(id)).ok).toBe(true);
    expect(serviceUuid).toContain("18f0");
    expect(characteristicUuid).toContain("2af1");
    expect((await transport.send(id, PRINT)).ok).toBe(true);
    expect(characteristic.written).toHaveLength(1);
    expect((await transport.close(id)).ok).toBe(true);
    expect(disconnected).toBe(true);
  });

  it("validates endpoints and prints over a WebSocket-like transport", async () => {
    const socket = new FakeWebSocket();
    const transport = new WebSocketPrinterTransport({
      factory: () => socket,
      endpoints: [
        { id: "good", name: "Lan printer", url: "ws://127.0.0.1:9100" },
        { id: "bad", url: "http://127.0.0.1:9100" },
      ],
      timeoutMs: 50,
    });
    const discovery = await transport.listDevices();
    expect(discovery.ok).toBe(true);
    if (!discovery.ok) return;
    expect(discovery.value).toHaveLength(1);
    const id = discovery.value[0]?.id ?? "";
    expect(id).toBe("net:good");

    const opening = transport.open(id);
    socket.open();
    expect((await opening).ok).toBe(true);
    expect((await transport.getStatus(id)).ok).toBe(true);
    expect((await transport.send(id, PRINT)).ok).toBe(true);
    expect(socket.sent).toHaveLength(1);

    const unsupported = await transport.send("net:unknown", PRINT);
    expect(unsupported.ok).toBe(false);
    if (!unsupported.ok) expect(unsupported.error.code).toBe("NOT_FOUND");
  });

  it("fails websocket opens cleanly on socket errors", async () => {
    const socket = new FakeWebSocket();
    const transport = new WebSocketPrinterTransport({ factory: () => socket, endpoints: [{ id: "p", url: "ws://x" }] });
    const discovery = await transport.listDevices();
    if (!discovery.ok) return;
    const id = discovery.value[0]?.id ?? "";
    const opening = transport.open(id);
    socket.fail();
    const result = await opening;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("TRANSPORT");
  });
});

describe("BrowserHardwareAdapter", () => {
  it("aggregates injected transports into one facade", async () => {
    const device = new FakeUsbDevice();
    const adapter = new BrowserHardwareAdapter({ usb: { getDevices: async () => [device] } });
    const discovery = await adapter.discover();
    expect(discovery.ok).toBe(true);
    if (!discovery.ok) return;
    const id = discovery.value[0]?.id ?? "";
    expect(discovery.value[0]?.platform).toBe("browser");
    expect((await adapter.connect(id)).ok).toBe(true);
    const printed = await adapter.printReceipt(id, RECEIPT);
    expect(printed.ok).toBe(true);
    expect(device.written).toHaveLength(1);
  });

  it("returns empty discovery and an unavailable status without browser APIs", async () => {
    const adapter = new BrowserHardwareAdapter();
    const discovery = await adapter.discover();
    expect(discovery.ok).toBe(true);
    if (!discovery.ok) return;
    expect(discovery.value).toEqual([]);
    const status = await adapter.getStatus();
    expect(status.ok).toBe(true);
    if (status.ok) expect(status.value.overall).toBe("unavailable");
  });
});
