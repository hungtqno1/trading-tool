import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { emaCloudDef } from "./ema-cloud.js";

const BASE = Date.UTC(2026, 10, 27);

function candle(i: number, c: number): Candle {
  return { ts: BASE + (i - 1) * 60_000, o: c, h: c + 1, l: c - 1, c, v: 100, closed: true };
}

describe("EMA Cloud", () => {
  it("gia tri tinh tay: fast=2, slow=3 tren [10..14] — moi duong null theo key cua no", () => {
    const st = emaCloudDef.create({ fast: 2, slow: 3 });
    const out = [10, 11, 12, 13, 14].map((c, i) => st.commit(candle(i + 1, c)));
    expect(out[0]).toEqual({ fast: null, slow: null });
    // Nen 2: fast EMA(2) seed 10.5 da co; slow chua du.
    expect(out[1]).toEqual({ fast: 10.5, slow: null });
    // Nen 3: fast 11.5; slow EMA(3) seed 11.
    expect(out[2]?.fast).toBeCloseTo(11.5, 12);
    expect(out[2]?.slow).toBeCloseTo(11, 12);
    expect(out[3]?.fast).toBeCloseTo(12.5, 12);
    expect(out[3]?.slow).toBeCloseTo(12, 12);
    expect(out[4]?.fast).toBeCloseTo(13.5, 12);
    expect(out[4]?.slow).toBeCloseTo(13, 12);
  });

  it("warmup = slow (luc dai day du ca 2 duong); mac dinh 55", () => {
    expect(emaCloudDef.warmup({ fast: 21, slow: 55 })).toBe(55);
    expect(emaCloudDef.warmup({ fast: 2, slow: 3 })).toBe(3);
  });

  it("update khong lam sai commit; nen missing duoc bo qua", () => {
    const st = emaCloudDef.create({ fast: 2, slow: 3 });
    [10, 11, 12].forEach((c, i) => st.commit(candle(i + 1, c)));
    st.update(candle(4, 999));
    expect(st.commit(candle(4, 13))).toEqual({
      fast: expect.closeTo(12.5, 12),
      slow: expect.closeTo(12, 12),
    });
    expect(st.commit({ ...candle(5, 14), missing: true })).toEqual({
      fast: expect.closeTo(12.5, 12),
      slow: expect.closeTo(12, 12),
    });
    expect(st.commit(candle(5, 14)).fast).toBeCloseTo(13.5, 12);
  });

  it("validate tham so", () => {
    expect(() => emaCloudDef.create({ fast: 0, slow: 55 })).toThrow(/fast/);
    expect(() => emaCloudDef.create({ fast: 21, slow: 0 })).toThrow(/slow/);
  });
});
