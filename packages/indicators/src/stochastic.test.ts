import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { stochasticDef } from "./stochastic.js";

const BASE = Date.UTC(2026, 10, 27);
const DEFAULTS = { kPeriod: 14, dPeriod: 3, smooth: 3, overbought: 80, oversold: 20 };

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
  candle(4, 12, 10, 11),
  candle(5, 14, 12, 13),
];

describe("Stochastic", () => {
  it("gia tri tinh tay: kPeriod 3, smooth 2, dPeriod 2", () => {
    const st = stochasticDef.create({
      kPeriod: 3,
      smooth: 2,
      dPeriod: 2,
      overbought: 80,
      oversold: 20,
    });
    const out = CANDLES.map((c) => st.commit(c));
    expect(out[0]).toEqual({ k: null, d: null });
    expect(out[1]).toEqual({ k: null, d: null });
    expect(out[2]).toEqual({ k: null, d: null });
    // rawK: 75, 100/3, 75 -> k4 = (75+100/3)/2 = 325/6, d chua co.
    expect(out[3]?.k).toBeCloseTo(325 / 6, 9);
    expect(out[3]?.d).toBeNull();
    // k5 = (100/3+75)/2 = 325/6; d5 = (325/6+325/6)/2 = 325/6.
    expect(out[4]?.k).toBeCloseTo(325 / 6, 9);
    expect(out[4]?.d).toBeCloseTo(325 / 6, 9);
  });

  it("truong hop bien: HH == LL -> rawK = 50", () => {
    const st = stochasticDef.create({
      kPeriod: 3,
      smooth: 2,
      dPeriod: 2,
      overbought: 80,
      oversold: 20,
    });
    const flat = [1, 2, 3, 4, 5].map((i) => candle(i, 10, 10, 10));
    const out = flat.map((c) => st.commit(c));
    expect(out[3]?.k).toBeCloseTo(50, 12);
    expect(out[4]?.k).toBeCloseTo(50, 12);
    expect(out[4]?.d).toBeCloseTo(50, 12);
  });

  it("warmup mac dinh 18; k tu nen 16, d tu nen 18", () => {
    expect(stochasticDef.warmup(DEFAULTS)).toBe(18);
    const st = stochasticDef.create(DEFAULTS);
    const rising = Array.from({ length: 20 }, (_, i) => candle(i + 1, 11 + i, 9 + i, 10 + i));
    const out = rising.map((c) => st.commit(c));
    expect(out[14]?.k).toBeNull();
    expect(out[15]?.k).not.toBeNull();
    expect(out[16]?.d).toBeNull();
    expect(out[17]?.d).not.toBeNull();
  });

  it("update khong lam sai commit; nen missing duoc bo qua", () => {
    const st = stochasticDef.create({
      kPeriod: 3,
      smooth: 2,
      dPeriod: 2,
      overbought: 80,
      oversold: 20,
    });
    CANDLES.slice(0, 4).forEach((c) => st.commit(c));
    st.update(candle(5, 99, 1, 13));
    expect(st.commit(at(CANDLES, 4)).k).toBeCloseTo(325 / 6, 9);
    expect(st.commit({ ...candle(6, 14, 12, 13), missing: true }).k).toBeCloseTo(325 / 6, 9);
  });

  it("validate tham so", () => {
    expect(() =>
      stochasticDef.create({ kPeriod: 0, dPeriod: 3, smooth: 3, overbought: 80, oversold: 20 }),
    ).toThrow(/kPeriod/);
    expect(() =>
      stochasticDef.create({ kPeriod: 14, dPeriod: 0, smooth: 3, overbought: 80, oversold: 20 }),
    ).toThrow(/dPeriod/);
  });
});
