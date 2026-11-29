import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { liquidityDef } from "./liquidity.js";

const BASE = Date.UTC(2026, 10, 27);

function candle(i: number, h: number, l: number, c: number): Candle {
  return { ts: BASE + (i - 1) * 60_000, o: c, h, l, c, v: 100, closed: true };
}
/** Lay phan tu chac chan ton tai (noUncheckedIndexedAccess bat buoc xu ly undefined). */
function at<T>(arr: readonly T[], i: number): T {
  const v = arr[i];
  if (v === undefined) throw new Error(`index ${i} out of range`);
  return v;
}

const CANDLES = [
  candle(1, 11, 9, 10),
  candle(2, 12, 10, 11),
  candle(3, 14, 11, 12),
  candle(4, 12, 10, 11),
  candle(5, 11, 9, 10),
  candle(6, 13, 10, 13),
  candle(7, 12, 9, 12),
  candle(8, 11, 10, 11),
  candle(9, 16, 14, 15),
  candle(10, 16, 7, 8),
];

describe("Swing High/Low Liquidity", () => {
  it("gia tri tinh tay: swing high 14 xac nhan o nen 5, swing low 9 o nen 7", () => {
    const st = liquidityDef.create({ fractal: 5 });
    const out = CANDLES.slice(0, 8).map((c) => st.commit(c));
    expect(out[0]).toEqual({ swingHigh: null, swingLow: null });
    expect(out[3]).toEqual({ swingHigh: null, swingLow: null });
    expect(out[4]).toEqual({ swingHigh: 14, swingLow: null });
    expect(out[5]).toEqual({ swingHigh: 14, swingLow: null });
    expect(out[6]).toEqual({ swingHigh: 14, swingLow: 9 });
    // Nen 8: tam moi swing high 13 (tam c6: 13 > 11, 12 va >= 12, 11).
    expect(out[7]).toEqual({ swingHigh: 13, swingLow: 9 });
  });

  it("quet: close tren swing high / duoi swing low thi muc mat", () => {
    const st = liquidityDef.create({ fractal: 5 });
    CANDLES.slice(0, 8).forEach((c) => st.commit(c));
    // Nen 9 close 15 > ca 14 va 13 -> swingHigh null, swingLow van 9.
    expect(st.commit(at(CANDLES, 8))).toEqual({ swingHigh: null, swingLow: 9 });
    // Nen 10 close 8 < 9 -> swingLow null.
    expect(st.commit(at(CANDLES, 9))).toEqual({ swingHigh: null, swingLow: null });
  });

  it("tham so khac: fractal 3 (side 1), tam xac nhan o nen 3", () => {
    expect(liquidityDef.warmup({ fractal: 5 })).toBe(5);
    expect(liquidityDef.warmup({ fractal: 3 })).toBe(3);
    const st = liquidityDef.create({ fractal: 3 });
    st.commit(candle(1, 10, 9, 9));
    st.commit(candle(2, 12, 8, 10));
    expect(st.commit(candle(3, 11, 9, 11))).toEqual({ swingHigh: 12, swingLow: 8 });
  });

  it("update khong lam sai commit; nen missing duoc bo qua", () => {
    const st = liquidityDef.create({ fractal: 5 });
    CANDLES.slice(0, 5).forEach((c) => st.commit(c));
    st.update(candle(6, 99, 1, 13));
    expect(st.commit(at(CANDLES, 5))).toEqual({ swingHigh: 14, swingLow: null });
    expect(st.commit({ ...at(CANDLES, 6), missing: true })).toEqual({
      swingHigh: 14,
      swingLow: null,
    });
    expect(st.commit(at(CANDLES, 6))).toEqual({ swingHigh: 14, swingLow: 9 });
  });

  it("validate tham so", () => {
    expect(() => liquidityDef.create({ fractal: 2 })).toThrow(/fractal/);
    expect(() => liquidityDef.create({ fractal: 4.5 })).toThrow(/fractal/);
  });
});
