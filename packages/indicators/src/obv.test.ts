import { describe, expect, it } from "vitest";
import type { Candle, VolumeKind } from "@goldpulse/core";
import { obvDef } from "./obv.js";

function candle(ts: number, close: number, v: number, kind: VolumeKind): Candle {
  return { ts, o: close, h: close, l: close, c: close, v, closed: true, volumeKind: kind };
}

describe("OBV — On-Balance Volume (V11-2)", () => {
  it("nen 1 OBV = 0; tang/giam theo chieu dong cua, giu nguyen khi dong bang", () => {
    const state = obvDef.create({});
    const ex: VolumeKind = "exchange";
    expect(state.commit(candle(1, 10, 100, ex))).toEqual({ value: 0 });
    expect(state.commit(candle(2, 12, 200, ex))).toEqual({ value: 200 });
    expect(state.commit(candle(3, 12, 300, ex))).toEqual({ value: 200 });
    expect(state.commit(candle(4, 9, 400, ex))).toEqual({ value: -200 });
    expect(state.commit(candle(5, 11, 500, ex))).toEqual({ value: 300 });
  });

  it("nen volume khong dung duoc -> null, giu OBV cu, van cap nhat prevClose", () => {
    const state = obvDef.create({});
    const ex: VolumeKind = "exchange";
    const tick: VolumeKind = "tick";
    state.commit(candle(1, 10, 100, ex));
    state.commit(candle(2, 12, 200, ex)); // OBV 200
    expect(state.commit(candle(3, 12, 0, tick))).toEqual({ value: null });
    // Nen sau so voi close 12 (da cap nhat), khong phai close 12 cua nen 2 — o day cung 12 nen tang tu 200.
    expect(state.commit(candle(4, 13, 100, tick))).toEqual({ value: 300 });
    expect(state.commit(candle(5, 14, 999, "unknown"))).toEqual({ value: null });
    expect(state.commit(candle(6, 15, 50, ex))).toEqual({ value: 350 });
  });

  it("nen missing tra gia tri cuoi; warmup = 1", () => {
    const state = obvDef.create({});
    const ex: VolumeKind = "exchange";
    state.commit(candle(1, 10, 100, ex));
    state.commit(candle(2, 12, 200, ex));
    expect(state.commit({ ...candle(3, 9, 400, ex), missing: true })).toEqual({ value: 200 });
    expect(obvDef.warmup({})).toBe(1);
  });
});
