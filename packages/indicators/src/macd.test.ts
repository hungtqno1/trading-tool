import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { macdDef } from "./macd.js";

const BASE = Date.UTC(2026, 10, 27);

function candle(i: number, c: number): Candle {
  return { ts: BASE + (i - 1) * 60_000, o: c, h: c + 1, l: c - 1, c, v: 100, closed: true };
}

describe("MACD", () => {
  it("gia tri tinh tay: fast 2, slow 3, signal 2 tren [10,12,11,13,12,14]", () => {
    const st = macdDef.create({ fast: 2, slow: 3, signal: 2 });
    const out = [10, 12, 11, 13, 12, 14].map((c, i) => st.commit(candle(i + 1, c)));
    expect(out[0]).toEqual({ macd: null, signal: null, histogram: null });
    expect(out[1]).toEqual({ macd: null, signal: null, histogram: null });
    // macd: 0, 1/3, 1/9, 10/27.
    expect(out[2]?.macd).toBeCloseTo(0, 12);
    expect(out[2]?.signal).toBeNull();
    // Nen 4: seed signal = (0+1/3)/2 = 1/6 — seed NAY CHINH LA signal tai
    // nen 4 (ADR-0004); histogram = 1/3 - 1/6 = 1/6.
    expect(out[3]?.macd).toBeCloseTo(1 / 3, 9);
    expect(out[3]?.signal).toBeCloseTo(1 / 6, 9);
    expect(out[3]?.histogram).toBeCloseTo(1 / 6, 9);
    // signal5 = (1/9)*(2/3) + (1/6)*(1/3) = 7/54; hist5 = 1/9 - 7/54 = -1/54.
    expect(out[4]?.macd).toBeCloseTo(1 / 9, 9);
    expect(out[4]?.signal).toBeCloseTo(7 / 54, 9);
    expect(out[4]?.histogram).toBeCloseTo(-1 / 54, 9);
    // signal6 = (10/27)*(2/3) + (7/54)*(1/3) = 47/162; hist6 = 13/162.
    expect(out[5]?.macd).toBeCloseTo(10 / 27, 9);
    expect(out[5]?.signal).toBeCloseTo(47 / 162, 9);
    expect(out[5]?.histogram).toBeCloseTo(13 / 162, 9);
  });

  it("mac dinh: macd tu nen 26, signal/histogram tu nen 34", () => {
    expect(macdDef.warmup({ fast: 12, slow: 26, signal: 9 })).toBe(26);
    const st = macdDef.create({ fast: 12, slow: 26, signal: 9 });
    const rising = Array.from({ length: 40 }, (_, i) => candle(i + 1, 10 + i));
    const out = rising.map((c) => st.commit(c));
    expect(out[24]?.macd).toBeNull();
    expect(out[25]?.macd).not.toBeNull();
    expect(out[32]?.signal).toBeNull();
    expect(out[32]?.histogram).toBeNull();
    expect(out[33]?.signal).not.toBeNull();
    expect(out[33]?.histogram).not.toBeNull();
  });

  it("update khong lam sai commit; nen missing duoc bo qua", () => {
    const st = macdDef.create({ fast: 2, slow: 3, signal: 2 });
    [10, 12, 11, 13, 12].forEach((c, i) => st.commit(candle(i + 1, c)));
    st.update(candle(6, 999));
    expect(st.commit(candle(6, 14)).macd).toBeCloseTo(10 / 27, 9);
    expect(st.commit({ ...candle(7, 15), missing: true }).macd).toBeCloseTo(10 / 27, 9);
  });

  it("validate tham so", () => {
    expect(() => macdDef.create({ fast: 0, slow: 26, signal: 9 })).toThrow(/fast/);
    expect(() => macdDef.create({ fast: 12, slow: 26, signal: 0 })).toThrow(/signal/);
  });
});
