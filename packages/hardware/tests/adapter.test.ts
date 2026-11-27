import { describe, expect, it } from "vitest";
import { TransportBackedAdapter } from "../src/adapter";
import { ESC } from "../src/escpos";
import type { DeviceDescriptor, DeviceKind, ReceiptRequest, TransportCommand } from "../src/index";
import { FakeTransport, ThrowingTransport } from "./fakes";

const RECEIPT: ReceiptRequest = {
  orderNumber: "T-7",
  width: "58mm",
  lines: [{ label: "Idli", quantity: 3, amountMinor: 9000 }],
  subtotalMinor: 9000,
  taxMinor: 0,
  totalMinor: 9000,
};

function byKind<K extends DeviceKind>(
  devices: readonly DeviceDescriptor[],
  kind: K,
): Extract<DeviceDescriptor, { kind: K }> | undefined {
  return devices.find((device): device is Extract<DeviceDescriptor, { kind: K }> => device.kind === kind);
}

function commandOf(commands: readonly { command: TransportCommand }[], type: TransportCommand["type"]): TransportCommand | undefined {
  return commands.find((entry) => entry.command.type === type)?.command;
}

function createAdapter(transport = new FakeTransport()): { adapter: TransportBackedAdapter; transport: FakeTransport } {
  return {
    adapter: new TransportBackedAdapter({
      id: "test-adapter",
      platform: "browser",
      transport,
      now: () => new Date("2026-01-01T00:00:00.000Z"),
    }),
    transport,
  };
}

describe("transport-backed adapter", () => {
  it("discovers devices with narrowed, honest capabilities", async () => {
    const { adapter } = createAdapter();
    const result = await adapter.discover();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toHaveLength(5);
    const receipt = byKind(result.value, "receipt-printer");
    const scanner = byKind(result.value, "scanner");
    expect(receipt?.capabilities.paperWidths).toEqual(["58mm", "80mm"]);
    expect(receipt?.capabilities.connections).toEqual(["usb"]);
    expect(receipt?.capabilities.tamil.embeddedFont).toBe(false);
    expect(scanner?.capabilities.symbologies).toContain("QR");
    expect(adapter.getDevices()).toHaveLength(5);
  });

  it("connects, prints ESC/POS bytes and emits typed print events", async () => {
    const { adapter, transport } = createAdapter();
    await adapter.discover();
    expect((await adapter.connect("receipt-1")).ok).toBe(true);
    const seen: string[] = [];
    adapter.on("print", (event) => seen.push(`${event.kind}:${event.deviceId}`));

    const printed = await adapter.printReceipt("receipt-1", RECEIPT);
    expect(printed.ok).toBe(true);
    if (!printed.ok) return;
    expect(printed.value.jobId).toBe("fake-job");
    expect(printed.value.tamilFallback.embeddedFont).toBe(false);
    expect(seen).toEqual(["receipt-printer:receipt-1"]);

    const command = commandOf(transport.commands, "print");
    expect(command?.type).toBe("print");
    if (command?.type === "print") {
      expect(command.width).toBe("58mm");
      expect(command.kind).toBe("receipt-printer");
      expect(command.bytes[0]).toBe(ESC);
    }

    expect((await adapter.disconnect("receipt-1")).ok).toBe(true);
    const afterDisconnect = await adapter.printReceipt("receipt-1", RECEIPT);
    expect(afterDisconnect.ok).toBe(false);
    if (!afterDisconnect.ok) expect(afterDisconnect.error.code).toBe("NOT_CONNECTED");
  });

  it("rejects operations against the wrong device kind", async () => {
    const { adapter } = createAdapter();
    await adapter.discover();
    const result = await adapter.printReceipt("drawer-1", RECEIPT);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("INVALID_ARGUMENT");
  });

  it("aggregates status and reports transport-level errors", async () => {
    const { adapter, transport } = createAdapter();
    await adapter.discover();
    await adapter.connect("receipt-1");
    const statuses: string[] = [];
    adapter.on("status", (status) => statuses.push(status.overall));

    transport.reportedState = "error";
    const status = await adapter.getStatus();
    expect(status.ok).toBe(true);
    if (!status.ok) return;
    expect(status.value.overall).toBe("error");
    expect(byKindDevices(status.value.devices, "receipt-printer")?.state).toBe("error");
    expect(statuses).toContain("error");
  });

  it("forwards scan events and clamps scanner configuration", async () => {
    const { adapter, transport } = createAdapter();
    await adapter.discover();
    await adapter.connect("scanner-1");
    const codes: string[] = [];
    adapter.on("scan", (event) => codes.push(`${event.code}:${event.symbology}:${event.source}`));

    transport.emit({ type: "scan", deviceId: "scanner-1", code: "QR-123", symbology: "QR", source: "hid" });
    expect(codes).toEqual(["QR-123:QR:hid"]);
    expect((await adapter.startScanning("scanner-1")).ok).toBe(true);
    expect(
      (
        await adapter.configureScanner("scanner-1", { enabled: true, minLength: 0, maxLength: 999, interKeyDelayMs: 1 })
      ).ok,
    ).toBe(true);

    const config = commandOf(transport.commands, "scan.configure");
    expect(config?.type).toBe("scan.configure");
    if (config?.type === "scan.configure") {
      expect(config.config).toEqual({ enabled: true, minLength: 1, maxLength: 128, interKeyDelayMs: 10 });
    }
  });

  it("sends drawer pulses and clamps display lines", async () => {
    const { adapter, transport } = createAdapter();
    await adapter.discover();
    await adapter.connect("drawer-1");
    await adapter.connect("display-1");

    const drawerEvents: string[] = [];
    const displayEvents: string[][] = [];
    adapter.on("drawer", (event) => drawerEvents.push(event.deviceId));
    adapter.on("display", (event) => displayEvents.push([...event.lines]));

    expect((await adapter.openDrawer("drawer-1", { pulseMs: 5_000 })).ok).toBe(true);
    expect((await adapter.showOnCustomerDisplay("display-1", { lines: ["one", "two", "three"] })).ok).toBe(true);
    expect(drawerEvents).toEqual(["drawer-1"]);
    expect(displayEvents).toEqual([["one", "two"]]);

    const drawer = commandOf(transport.commands, "drawer");
    expect(drawer?.type).toBe("drawer");
    if (drawer?.type === "drawer") expect(drawer.pulseMs).toBe(1000);
  });

  it("converts transport failures into typed results without throwing", async () => {
    const { adapter, transport } = createAdapter();
    await adapter.discover();
    await adapter.connect("receipt-1");
    transport.failSend = true;
    const failures: string[] = [];
    adapter.on("device:error", (failure) => failures.push(failure.code));

    const result = await adapter.printReceipt("receipt-1", RECEIPT);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("TRANSPORT");
    expect(failures).toContain("TRANSPORT");
  });

  it("never lets a throwing transport escape", async () => {
    const adapter = new TransportBackedAdapter({
      id: "throwing",
      platform: "browser",
      transport: new ThrowingTransport(),
    });
    const discovery = await adapter.discover();
    const connection = await adapter.connect("receipt-1");
    expect(discovery.ok).toBe(false);
    expect(connection.ok).toBe(false);
    if (!discovery.ok) expect(discovery.error.code).toBe("UNKNOWN");
    if (!connection.ok) expect(connection.error.code).toBe("NOT_FOUND");
  });

  it("disposes cleanly and rejects further operations", async () => {
    const { adapter } = createAdapter();
    await adapter.discover();
    await adapter.connect("receipt-1");
    expect((await adapter.dispose()).ok).toBe(true);
    const result = await adapter.getStatus();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("DISPOSED");
  });
});

function byKindDevices(devices: readonly { kind: DeviceKind; state: string }[], kind: DeviceKind) {
  return devices.find((device) => device.kind === kind);
}
