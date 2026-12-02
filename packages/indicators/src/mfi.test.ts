import { describe, expect, it } from "vitest";
import type { Candle, VolumeKind } from "@goldpulse/core";
import { mfiDef } from "./mfi.js";

function candle(ts: number, h: number, l: number, c: number, v: number, kind: VolumeKind): Candle {
  return { ts, o: c, h, l, c, v, closed: true, volumeKind: kind };
}

describe("MFI — Money Flow Index (V11-2)", () => {
  it("tinh tay period 3: MFI = 100 - 100/(1 + dong duong/dong am)", () => {
    const state = mfiDef.create({ period: 3 });
    const ex: VolumeKind = "exchange";
    // typical: 9 -> 10 -> 11 -> 10 -> 11.333
    expect(state.commit(candle(1, 10, 8, 9, 100, ex))).toEqual({ value: null });
    expect(state.commit(candle(2, 11, 9, 10, 100, ex))).toEqual({ value: null });
    expect(state.commit(candle(3, 12, 10, 11, 200, ex))).toEqual({ value: null });
    // pos 1000+2200=3200, neg 3000 -> 51.6129
    expect(state.commit(candle(4, 11, 9, 10, 300, ex)).value).toBeCloseTo(51.6129, 3);
    // pos 2200+1133.33=3333.33, neg 3000 -> 52.6316
    expect(state.commit(candle(5, 12, 10, 12, 100, ex)).value).toBeCloseTo(52.6316, 3);
  });

  it("nen volume khong dung duoc -> null cho toi khi du 3 nen hop le lien tiep", () => {
    const state = mfiDef.create({ period: 3 });
    const ex: VolumeKind = "exchange";
    const tick: VolumeKind = "tick";
    state.commit(candle(1, 10, 8, 9, 100, ex));
    state.commit(candle(2, 11, 9, 10, 100, ex));
    state.commit(candle(3, 12, 10, 11, 200, ex));
    state.commit(candle(4, 11, 9, 10, 300, ex)); // MFI hop le
    expect(state.commit(candle(5, 13, 11, 12, 0, tick))).toEqual({ value: null });
    expect(state.commit(candle(6, 14, 12, 13, 50, tick))).toEqual({ value: null });
    expect(state.commit(candle(7, 15, 13, 14, 60, tick))).toEqual({ value: null });
    expect(state.commit(candle(8, 16, 14, 15, 70, tick))).toEqual({ value: 100 });
  });

  it("toan dong am -> 0; typical khong doi -> 50 (dong tien khong vao ben nao)", () => {
    const down = mfiDef.create({ period: 3 });
    const ex: VolumeKind = "exchange";
    down.commit(candle(1, 13, 11, 12, 100, ex));
    down.commit(candle(2, 12, 10, 11, 100, ex));
    down.commit(candle(3, 11, 9, 10, 100, ex));
    expect(down.commit(candle(4, 10, 8, 9, 100, ex))).toEqual({ value: 0 });

    const flat = mfiDef.create({ period: 3 });
    flat.commit(candle(1, 11, 9, 10, 100, ex));
    flat.commit(candle(2, 11, 9, 10, 100, ex));
    flat.commit(candle(3, 11, 9, 10, 100, ex));
    expect(flat.commit(candle(4, 11, 9, 10, 100, ex))).toEqual({ value: 50 });
  });

  it("volumeKind unknown -> null; warmup = period + 1; validateParams", () => {
    const state = mfiDef.create({ period: 3 });
    expect(state.commit(candle(1, 10, 8, 9, 999, "unknown"))).toEqual({ value: null });
    expect(mfiDef.warmup({ period: 14 })).toBe(15);
    expect(() => mfiDef.create({ period: 0 })).toThrow();
  });
});
