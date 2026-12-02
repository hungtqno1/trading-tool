import { describe, expect, it } from "vitest";
import type { Candle, VolumeKind } from "@goldpulse/core";
import { volumeDef } from "./volume.js";

function candle(ts: number, v: number, kind: VolumeKind, close = 100, closed = true): Candle {
  return { ts, o: close, h: close, l: close, c: close, v, closed, volumeKind: kind };
}

describe("Volume — cot volume + SMA (V11-2)", () => {
  it("value = volume nen; sma = SMA20 (o day period 3) khi du nen hop le", () => {
    const state = volumeDef.create({ period: 3 });
    const ex: VolumeKind = "exchange";
    expect(state.commit(candle(1, 100, ex))).toEqual({ value: 100, sma: null });
    expect(state.commit(candle(2, 200, ex))).toEqual({ value: 200, sma: null });
    expect(state.commit(candle(3, 300, ex))).toEqual({ value: 300, sma: 200 });
    expect(state.commit(candle(4, 400, ex))).toEqual({ value: 400, sma: 300 });
  });

  it("tick volume = 0 -> null (TC-26); SMA null cho toi khi du 3 nen hop le lien tiep", () => {
    const state = volumeDef.create({ period: 3 });
    const ex: VolumeKind = "exchange";
    const tick: VolumeKind = "tick";
    state.commit(candle(1, 100, ex));
    state.commit(candle(2, 200, ex));
    state.commit(candle(3, 300, ex));
    expect(state.commit(candle(4, 0, tick))).toEqual({ value: null, sma: null });
    expect(state.commit(candle(5, 50, tick))).toEqual({ value: 50, sma: null });
    expect(state.commit(candle(6, 60, tick))).toEqual({ value: 60, sma: null });
    expect(state.commit(candle(7, 70, tick))).toEqual({ value: 70, sma: 60 });
  });

  it("volumeKind unknown -> null (khong dung volume chua xac minh); volume am -> null", () => {
    const state = volumeDef.create({ period: 3 });
    expect(state.commit(candle(1, 999, "unknown"))).toEqual({ value: null, sma: null });
    expect(state.commit(candle(2, -5, "exchange"))).toEqual({ value: null, sma: null });
  });

  it("nen missing tra gia tri cuoi; update() khong doi trang thai", () => {
    const state = volumeDef.create({ period: 3 });
    const ex: VolumeKind = "exchange";
    state.commit(candle(1, 100, ex));
    state.commit(candle(2, 200, ex));
    state.commit(candle(3, 300, ex));
    expect(state.commit({ ...candle(4, 0, ex), missing: true })).toEqual({
      value: 300,
      sma: 200,
    });
    // Nen dang chay: tinh tam, khong commit.
    expect(state.update(candle(4, 1000, ex, 100, false))).toEqual({ value: 1000, sma: 500 });
    expect(state.commit(candle(4, 400, ex))).toEqual({ value: 400, sma: 300 });
  });

  it("warmup = period; validateParams nem period khong hop le", () => {
    expect(volumeDef.warmup({ period: 20 })).toBe(20);
    expect(() => volumeDef.create({ period: 0 })).toThrow();
    expect(() => volumeDef.create({ period: 1.5 })).toThrow();
  });
});
