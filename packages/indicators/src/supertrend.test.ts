import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { supertrendDef } from "./supertrend.js";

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

// ATR(2) = 2 xuyen suot (moi TR tu nen 2 = 2); mult = 1.
// Quy uoc ADR-0004: ATR(2) khac null tu nen 3 -> SuperTrend tu nen 3.
const CANDLES = [
  candle(1, 11, 9, 10),
  candle(2, 12, 10, 11),
  candle(3, 13, 11, 12),
  candle(4, 14, 12, 13),
  candle(5, 13, 11, 12),
];

describe("SuperTrend", () => {
  it("gia tri tinh tay: atrPeriod 2, mult 1 — lat chieu theo cong thuc", () => {
    const st = supertrendDef.create({ atrPeriod: 2, multiplier: 1 });
    const out = CANDLES.map((c) => st.commit(c));
    expect(out[0]).toEqual({ value: null, dir: null });
    expect(out[1]).toEqual({ value: null, dir: null });
    // Nen 3: ATR dau tien = 2; trend 1, finalU 14, finalL 10 -> value 10, dir 1.
    expect(out[2]).toEqual({ value: 10, dir: 1 });
    // Nen 4: close 13 <= finalU 14 -> lat xuong, value = finalU 14.
    expect(out[3]).toEqual({ value: 14, dir: -1 });
    // Nen 5: close 12 >= finalL 11 -> lat len, value = finalL 11.
    expect(out[4]).toEqual({ value: 11, dir: 1 });
  });

  it("warmup = atrPeriod + 1; mac dinh 11", () => {
    expect(supertrendDef.warmup({ atrPeriod: 10, multiplier: 3 })).toBe(11);
  });

  it("update nhieu bien the khong lam sai commit; nen missing duoc bo qua", () => {
    const st = supertrendDef.create({ atrPeriod: 2, multiplier: 1 });
    st.commit(at(CANDLES, 0));
    st.commit(at(CANDLES, 1));
    st.update(candle(3, 20, 1, 12));
    expect(st.commit(at(CANDLES, 2))).toEqual({ value: 10, dir: 1 });
    expect(st.commit({ ...at(CANDLES, 3), missing: true })).toEqual({ value: 10, dir: 1 });
    expect(st.commit(at(CANDLES, 3))).toEqual({ value: 14, dir: -1 });
  });

  it("validate tham so", () => {
    expect(() => supertrendDef.create({ atrPeriod: 0, multiplier: 3 })).toThrow(/atrPeriod/);
    expect(() => supertrendDef.create({ atrPeriod: 10, multiplier: 0 })).toThrow(/multiplier/);
  });
});
