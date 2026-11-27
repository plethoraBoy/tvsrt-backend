import { describe, expect, it } from "vitest";
import { TypedEventEmitter } from "../src/events";
import { HardwareError, failure, guard, ok, toFailure } from "../src/result";
import type { HardwareEventMap } from "../src/types";

describe("typed results and failures", () => {
  it("normalizes thrown platform values into serializable failures", () => {
    expect(toFailure(new HardwareError(failure("TIMEOUT", "late"))).code).toBe("TIMEOUT");
    expect(toFailure({ code: "NOT_FOUND", message: "missing" }).code).toBe("NOT_FOUND");
    expect(toFailure({ name: "NotAllowedError", message: "denied" }).code).toBe("PERMISSION_DENIED");
    expect(toFailure({ name: "AbortError", message: "stop" }).code).toBe("CANCELLED");
    expect(toFailure({ message: "operation timed out" }).code).toBe("TIMEOUT");
    expect(toFailure("boom").message).toBe("boom");
    expect(ok(7)).toEqual({ ok: true, value: 7 });
  });

  it("guard always resolves with a typed failure", async () => {
    const result = await guard(async () => {
      throw new Error("synchronous failure");
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("UNKNOWN");
  });
});

describe("typed event emitter", () => {
  it("isolates throwing listeners", () => {
    const emitter = new TypedEventEmitter<HardwareEventMap>();
    let reached = false;
    emitter.on("device:error", () => {
      throw new Error("bad UI listener");
    });
    emitter.on("device:error", () => {
      reached = true;
    });
    expect(() => emitter.emit("device:error", failure("TRANSPORT", "wire broke"))).not.toThrow();
    expect(reached).toBe(true);
    expect(emitter.listenerCount("device:error")).toBe(2);
  });

  it("unsubscribes once listeners", () => {
    const emitter = new TypedEventEmitter<HardwareEventMap>();
    const seen: string[] = [];
    emitter.once("device:connected", (payload) => seen.push(payload.deviceId));
    emitter.emit("device:connected", { deviceId: "p1", kind: "receipt-printer" });
    emitter.emit("device:connected", { deviceId: "p2", kind: "receipt-printer" });
    expect(seen).toEqual(["p1"]);
  });
});
