import { describe, expect, it, vi } from "vitest";
import { EventBus } from "./event-bus.js";
import type { Candle } from "./types.js";

describe("EventBus", () => {
  it("subscribe / emit / unsubscribe", () => {
    const bus = new EventBus();
    const fn = vi.fn();
    const off = bus.on("tick", fn);
    bus.emit("tick", { symbol: "XAUUSD", ts: 1, last: 3669.5 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith({ symbol: "XAUUSD", ts: 1, last: 3669.5 });
    off();
    bus.emit("tick", { symbol: "XAUUSD", ts: 2, last: 3670 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(bus.listenerCount("tick")).toBe(0);
  });

  it("nhieu listener cung event, off() chi go 1 listener", () => {
    const bus = new EventBus();
    const a = vi.fn();
    const b = vi.fn();
    bus.on("candle:close", a);
    bus.on("candle:close", b);
    const c: Candle = { ts: 1, o: 1, h: 2, l: 1, c: 2, v: 5, closed: true };
    bus.emit("candle:close", c);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    bus.off("candle:close", a);
    bus.emit("candle:close", c);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
  });

  it("once() chi chay 1 lan", () => {
    const bus = new EventBus();
    const fn = vi.fn();
    bus.once("alert:pre", fn);
    const p = {
      ruleId: "r1",
      symbol: "XAUUSD",
      side: "BUY" as const,
      stage: "PRE" as const,
      price: 1,
      barTs: 1,
    };
    bus.emit("alert:pre", p);
    bus.emit("alert:pre", p);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("emit event khong co listener khong loi", () => {
    const bus = new EventBus();
    expect(() => bus.emit("tick", { symbol: "BTCUSDT", ts: 1, last: 97000 })).not.toThrow();
  });
});
