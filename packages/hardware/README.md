# @restaurant-pos/hardware

Device-agnostic hardware abstraction layer (HAL) for the Restaurant POS web, desktop and mobile apps. It exposes one typed facade for receipt/kitchen printers, barcode/QR scanners, cash drawers and customer displays, with adapters for browser APIs, Electron IPC and Expo native modules.

Raw TypeScript source is exported directly (`src/index.ts`), matching the other workspace packages. There are **no runtime dependencies**.

## Design

```
apps (web / desktop / mobile)
        │  HardwareAdapter (device-agnostic facade)
        ▼
TransportBackedAdapter ── lifecycle, capabilities, status, events, validation, errors
        │  DeviceTransport (bytes + commands, fully injectable)
        ▼
CompositeTransport ── Web USB / Web Bluetooth / WebSocket / IPC / Expo native
```

Every public operation resolves to `HardwareResult<T>`:

```ts
type HardwareResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: HardwareFailure }; // code, message, deviceId?, kind?, cause?
```

No public method throws. Platform exceptions, malformed IPC payloads, throwing event listeners and missing permissions are converted into typed failures (`UNSUPPORTED`, `PERMISSION_DENIED`, `NOT_FOUND`, `NOT_CONNECTED`, `INVALID_ARGUMENT`, `TIMEOUT`, `TRANSPORT`, `CANCELLED`, `DISPOSED`, `UNKNOWN`). `HardwareFailure` is a plain object, so it crosses Electron and React Native bridges without special handling.

## Quick start

### Browser (Web USB / Web Bluetooth / WebSocket printers)

```ts
import { BrowserHardwareAdapter } from "@restaurant-pos/hardware";

const hardware = new BrowserHardwareAdapter({
  usb: navigator.usb,                       // inject; omit when unavailable
  bluetooth: navigator.bluetooth,           // inject; omit when unavailable
  webSocketFactory: (url) => new WebSocket(url),
  networkEndpoints: [{ id: "counter", url: "ws://192.168.1.50:9100" }],
  peripherals: myScannerDrawerTransport,    // optional
});

const devices = await hardware.discover();
if (devices.ok) {
  const printer = devices.value.find((device) => device.kind === "receipt-printer");
  if (printer) {
    await hardware.connect(printer.id);
    const result = await hardware.printReceipt(printer.id, receiptRequest);
    if (!result.ok) showError(result.error.code, result.error.message);
  }
}

const unsubscribe = hardware.on("scan", (event) => handleBarcode(event.code, event.symbology));
// later: unsubscribe(); await hardware.dispose();
```

Do not enable `requestPermissionOnDiscover` outside a user-gesture flow; it invokes `requestDevice()` and can surface a typed `PERMISSION_DENIED`.

### Electron (IPC)

```ts
import { ElectronHardwareAdapter, HARDWARE_IPC_CHANNELS } from "@restaurant-pos/hardware";

const hardware = new ElectronHardwareAdapter({ bridge: window.electronHardware });
await hardware.discover();
```

The injected bridge only needs `invoke(channel, payload?)` and optionally `on(event, listener)`. Channel names are exported as `HARDWARE_IPC_CHANNELS` (`hardware:listDevices`, `hardware:open`, `hardware:close`, `hardware:getStatus`, `hardware:send`, `hardware:event`). IPC results may be bare values or `{ ok: true, value }` / `{ ok: false, error }`.

### Expo / React Native

```ts
import { ExpoHardwareAdapter } from "@restaurant-pos/hardware";
import { NativeModules } from "react-native";

const hardware = new ExpoHardwareAdapter({ nativeModule: NativeModules.RestaurantPosHardware });
await hardware.discover();
```

The native module may implement `listDevices`, `connect`, `disconnect`, `getStatus`, `send` and `addListener`. Missing methods resolve to `UNSUPPORTED` rather than throwing. Native modules are responsible for converting `Uint8Array` payloads to their bridge's preferred byte representation.

## Exported API (from `src/index.ts`)

- **Facade / lifecycle:** `HardwareAdapter`, `TransportBackedAdapter`, `aggregateDeviceState`
- **Device types:** `DeviceDescriptor`, `DeviceCapabilities`, `PrinterCapabilities`, `ScannerCapabilities`, `DrawerCapabilities`, `DisplayCapabilities`, `DeviceStatus`, `HardwareStatus`, `DeviceKind`, `PaperWidth`, `PrinterConnection`, `TransportKind`
- **Per-device interfaces:** `ReceiptPrinterDevice`, `KitchenPrinterDevice`, `ScannerDevice`, `CashDrawerDevice`, `CustomerDisplayDevice`
- **Requests / results:** `ReceiptRequest`, `KitchenTicketRequest`, `DrawerRequest`, `CustomerDisplayRequest`, `ScannerConfig`, `PrintResult`, `ReceiptLine`
- **Errors:** `HardwareResult`, `HardwareFailure`, `HardwareError`, `HardwareErrorCode`, `ok`, `fail`, `failure`, `toFailure`, `guard`
- **Events:** `HardwareEventMap`, `HardwareEventListener`, `TypedEventEmitter` (`status`, `device:discovered`, `device:connected`, `device:disconnected`, `device:error`, `scan`, `print`, `drawer`, `display`)
- **Transports:** `DeviceTransport`, `TransportCommand`, `TransportEvent`, `CompositeTransport`, `WebUsbPrinterTransport`, `WebBluetoothPrinterTransport`, `WebSocketPrinterTransport`, `ElectronIpcTransport`, `ExpoNativeTransport`
- **Platform adapters:** `BrowserHardwareAdapter`, `ElectronHardwareAdapter`, `ExpoHardwareAdapter`
- **ESC/POS:** `EscPosBuilder`, `ReceiptTextFormatter`, `buildReceiptCommand`, `buildKitchenTicketCommand`, `prepareReceipt`, `prepareKitchenTicket`, `formatReceiptText`, `formatKitchenTicketText`, `drawerPulseBytes`, `encodeText`, `decodeBytes`, `bytesToHex`, `columnsFor`, `RECEIPT_COLUMNS`, `ESC`, `GS`

## ESC/POS and Tamil text

`EscPosBuilder` emits UTF-8 ESC/POS bytes (init, alignment, bold, feed, cut, drawer pulse) for 58mm (32 columns) and 80mm (48 columns) paper. Receipt layout is available as plain text too, so the same formatter can feed HTML previews or native print APIs.

Tamil handling is deliberately honest:

- `TamilTextCapability.embeddedFont` is the literal `false`; this package never claims to embed a font.
- By default Tamil is emitted as UTF-8 and the job's `tamilFallback` reports `external-font-required` / `requiresExternalFont: true`. The printer firmware must provide Tamil glyphs.
- Pass `transliterateTamil` on a receipt/kitchen request (or `options.tamil.transliterate` to the builders) to use a caller-supplied converter. The job then reports `caller-transliteration` and lists the fields it changed. A throwing converter falls back to UTF-8 instead of breaking the print.

## Checks

```bash
yarn workspace @restaurant-pos/hardware typecheck
yarn workspace @restaurant-pos/hardware test
```

Tests are pure Vitest unit tests with injected transport doubles; no browser, IPC, native module or physical hardware is required.

## Recommended integration wiring (not performed here)

- The workspace glob `packages/*` already includes this package; no root manifest change is needed once the parent session chooses to wire it.
- Web: create one `BrowserHardwareAdapter` at app startup, inject `navigator.usb` / `navigator.bluetooth` only when present, and dispose on app teardown.
- Desktop: reuse `HARDWARE_IPC_CHANNELS` in the preload bridge and main-process handlers, mapping the existing hardware status view to `HardwareStatus`; the current printer formatter can be swapped for `formatReceiptText`/`buildReceiptCommand`.
- Mobile: register `NativeModules.RestaurantPosHardware` and forward native scan events to `addListener`.
- UI: subscribe to `status` and `device:error` for a shared connection banner; subscribe to `scan` in screens that accept barcode/QR input, and always call the returned unsubscribe function.
