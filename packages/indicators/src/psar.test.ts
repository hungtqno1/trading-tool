import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { psarDef } from "./psar.js";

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
  candle(6, 12, 8, 9),
  candle(7, 10, 7, 8),
];

describe("PSAR", () => {
  it("gia tri tinh tay: khoi tao tang, nen 3 KHONG clamp, AF tang dan, dao chieu o nen 6", () => {
    const st = psarDef.create({ af: 0.02, step: 0.02, max: 0.2 });
    const out = CANDLES.map((c) => st.commit(c));
    expect(out[0]?.value).toBeNull();
    // Nen 2: trend tang (11 >= 10), sar = low[1] = 9.
    expect(out[1]?.value).toBeCloseTo(9, 12);
    // Nen 3: sar = 9 + 0.02*(12-9) = 9.06, KHONG clamp (ADR-0004).
    expect(out[2]?.value).toBeCloseTo(9.06, 12);
    // Nen 4: sar = 9.06 + 0.04*(13-9.06) = 9.2176, clamp min(..., 11, 10) = 9.2176.
    expect(out[3]?.value).toBeCloseTo(9.2176, 12);
    // Nen 5: sar = 9.2176 + 0.06*(14-9.2176) = 9.504544.
    expect(out[4]?.value).toBeCloseTo(9.504544, 12);
    // Nen 6: low 8 <= sar -> dao chieu, sar = ep = 14.
    expect(out[5]?.value).toBeCloseTo(14, 12);
    // Nen 7 (trend giam): sar = 14 + 0.02*(8-14) = 13.88.
    expect(out[6]?.value).toBeCloseTo(13.88, 12);
  });

  it("dao chieu BAO GOM BANG: low == SAR (da clamp) thi dao o trend tang", () => {
    const st = psarDef.create({ af: 0.02, step: 0.02, max: 0.2 });
    st.commit(candle(1, 11, 10, 10));
    st.commit(candle(2, 60, 10, 11));
    // Nen 3: sar = 10 + 0.02*(60-10) = 11.0 chinh xac; low = 11.0 == sar
    // -> dao chieu (<=), sar = ep (da cap nhat len 61) = 61.
    expect(st.commit(candle(3, 61, 11, 30)).value).toBeCloseTo(61, 12);
  });

  it("khoi tao giam khi close[2] < close[1]: sar = high[1]", () => {
    const st = psarDef.create({ af: 0.02, step: 0.02, max: 0.2 });
    st.commit(candle(1, 11, 9, 10));
    expect(st.commit(candle(2, 10, 8, 9)).value).toBeCloseTo(11, 12);
  });

  it("warmup = 2; AF khong vuot max", () => {
    expect(psarDef.warmup({ af: 0.02, step: 0.02, max: 0.2 })).toBe(2);
    const st = psarDef.create({ af: 0.02, step: 0.1, max: 0.15 });
    // Chuoi tang dai: AF tang 0.1 moi nen co high moi, tran o 0.15.
    const rising = Array.from({ length: 8 }, (_, i) => candle(i + 1, 11 + i, 9 + i, 10 + i));
    const out = rising.map((c) => st.commit(c));
    expect(out[7]?.value).not.toBeNull();
    expect(Number.isFinite(out[7]?.value ?? Number.NaN)).toBe(true);
  });

  it("update khong lam sai commit; nen missing duoc bo qua", () => {
    const st = psarDef.create({ af: 0.02, step: 0.02, max: 0.2 });
    st.commit(at(CANDLES, 0));
    st.commit(at(CANDLES, 1));
    st.update(candle(3, 99, 1, 12));
    expect(st.commit(at(CANDLES, 2)).value).toBeCloseTo(9.06, 12);
    expect(st.commit({ ...at(CANDLES, 3), missing: true }).value).toBeCloseTo(9.06, 12);
    expect(st.commit(at(CANDLES, 3)).value).toBeCloseTo(9.2176, 12);
  });

  it("validate tham so", () => {
    expect(() => psarDef.create({ af: 0.02, step: 0, max: 0.2 })).toThrow(/step/);
    expect(() => psarDef.create({ af: 0.02, step: 0.3, max: 0.2 })).toThrow(/max/);
    expect(() => psarDef.create({ af: -0.01, step: 0.02, max: 0.2 })).toThrow(/af/);
  });
});
