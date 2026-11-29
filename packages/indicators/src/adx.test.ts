import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { adxDef } from "./adx.js";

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
  candle(3, 13, 11, 12),
  candle(4, 14, 12, 13),
  candle(5, 13, 11, 12),
  candle(6, 12, 10, 11),
  candle(7, 11, 9, 10),
];

describe("ADX / DMI", () => {
  it("gia tri tinh tay: period 3, seed tren nen 1..3 (nen 1 = 0) — DI tu nen 4, ADX tu nen 6", () => {
    const st = adxDef.create({ period: 3, threshold: 20 });
    const out = CANDLES.map((c) => st.commit(c));
    expect(out[0]).toEqual({ adx: null, plusDi: null, minusDi: null });
    expect(out[1]).toEqual({ adx: null, plusDi: null, minusDi: null });
    // Nen 3: seed lam min (nen 1 = 0): smTR 4/3, smPlus 2/3, smMinus 0 — DI van null.
    expect(out[2]).toEqual({ adx: null, plusDi: null, minusDi: null });
    // Nen 4: Wilder update tu seed -> +DI 50, -DI 0, DX 100.
    expect(out[3]?.plusDi).toBeCloseTo(50, 9);
    expect(out[3]?.minusDi).toBeCloseTo(0, 9);
    expect(out[3]?.adx).toBeNull();
    // Nen 5: +DI 700/23, -DI 450/23, DX 500/23.
    expect(out[4]?.plusDi).toBeCloseTo(700 / 23, 9);
    expect(out[4]?.minusDi).toBeCloseTo(450 / 23, 9);
    expect(out[4]?.adx).toBeNull();
    // Nen 6: +DI 1400/73, -DI 2250/73; ADX = (100+500/23+1700/73)/3 = 243500/5037.
    expect(out[5]?.plusDi).toBeCloseTo(1400 / 73, 9);
    expect(out[5]?.minusDi).toBeCloseTo(2250 / 73, 9);
    expect(out[5]?.adx).toBeCloseTo(243500 / 5037, 9);
    // Nen 7: ADX = (ADX6*2 + DX7)/3, DX7 = 11500/227 -> ~49.1151.
    expect(out[6]?.adx).toBeCloseTo((2 * (243500 / 5037) + 11500 / 227) / 3, 9);
  });

  it("truong hop bien: nen phang -> TR 0, DI 0, DX 0, ADX 0", () => {
    const st = adxDef.create({ period: 3, threshold: 20 });
    const flat = [1, 2, 3, 4, 5, 6, 7].map((i) => candle(i, 10, 10, 10));
    const out = flat.map((c) => st.commit(c));
    expect(out[3]).toEqual({ adx: null, plusDi: 0, minusDi: 0 });
    expect(out[5]?.adx).toBeCloseTo(0, 12);
  });

  it("warmup mac dinh 28; DI tu nen 15, ADX tu nen 28", () => {
    expect(adxDef.warmup({ period: 14, threshold: 20 })).toBe(28);
    const st = adxDef.create({ period: 14, threshold: 20 });
    const rising = Array.from({ length: 30 }, (_, i) => candle(i + 1, 11 + i, 9 + i, 10 + i));
    const out = rising.map((c) => st.commit(c));
    expect(out[13]?.plusDi).toBeNull();
    expect(out[14]?.plusDi).not.toBeNull();
    expect(out[26]?.adx).toBeNull();
    expect(out[27]?.adx).not.toBeNull();
  });

  it("update khong lam sai commit; nen missing duoc bo qua", () => {
    const st = adxDef.create({ period: 3, threshold: 20 });
    CANDLES.slice(0, 6).forEach((c) => st.commit(c));
    st.update(candle(7, 99, 1, 10));
    expect(st.commit(at(CANDLES, 6)).adx).toBeCloseTo((2 * (243500 / 5037) + 11500 / 227) / 3, 9);
    expect(st.commit({ ...candle(8, 10, 8, 9), missing: true }).adx).toBeCloseTo(
      (2 * (243500 / 5037) + 11500 / 227) / 3,
      9,
    );
  });

  it("validate tham so", () => {
    expect(() => adxDef.create({ period: 0, threshold: 20 })).toThrow(/period/);
    expect(() => adxDef.create({ period: 14, threshold: Number.NaN })).toThrow(/threshold/);
  });
});
