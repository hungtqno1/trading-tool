import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { bollingerDef } from "./bollinger.js";

const BASE = Date.UTC(2026, 10, 27);
const SD = Math.sqrt(2 / 3); // do lech chuan quan the cua [10,11,12] hoac [11,12,13]

function candle(i: number, c: number): Candle {
  return { ts: BASE + (i - 1) * 60_000, o: c, h: c + 1, l: c - 1, c, v: 100, closed: true };
}

describe("Bollinger Bands", () => {
  it("gia tri tinh tay: BB(3, 2) tren [10,11,12,13]", () => {
    const st = bollingerDef.create({ period: 3, stdDev: 2 });
    const out = [10, 11, 12, 13].map((c, i) => st.commit(candle(i + 1, c)));
    expect(out[0]).toEqual({ upper: null, middle: null, lower: null });
    expect(out[1]).toEqual({ upper: null, middle: null, lower: null });
    expect(out[2]?.middle).toBeCloseTo(11, 12);
    expect(out[2]?.upper).toBeCloseTo(11 + 2 * SD, 12);
    expect(out[2]?.lower).toBeCloseTo(11 - 2 * SD, 12);
    expect(out[3]?.middle).toBeCloseTo(12, 12);
    expect(out[3]?.upper).toBeCloseTo(12 + 2 * SD, 12);
    expect(out[3]?.lower).toBeCloseTo(12 - 2 * SD, 12);
  });

  it("gia phang: sd = 0 -> 3 duong trung nhau; stdDev 0 -> 3 duong trung nhau", () => {
    const st = bollingerDef.create({ period: 3, stdDev: 2 });
    [10, 10, 10].forEach((c, i) => st.commit(candle(i + 1, c)));
    const st2 = bollingerDef.create({ period: 3, stdDev: 2 });
    let last: Record<string, number | null> = { upper: null, middle: null, lower: null };
    [10, 10, 10].forEach((c, i) => {
      last = st2.commit(candle(i + 1, c));
    });
    expect(last).toEqual({ upper: 10, middle: 10, lower: 10 });
    const st3 = bollingerDef.create({ period: 3, stdDev: 0 });
    let last3 = last;
    [10, 11, 12].forEach((c, i) => {
      last3 = st3.commit(candle(i + 1, c));
    });
    expect(last3).toEqual({ upper: 11, middle: 11, lower: 11 });
  });

  it("warmup = period; update/missing nhu cac chi bao khac", () => {
    expect(bollingerDef.warmup({ period: 20, stdDev: 2 })).toBe(20);
    const st = bollingerDef.create({ period: 3, stdDev: 2 });
    [10, 11].forEach((c, i) => st.commit(candle(i + 1, c)));
    st.update(candle(3, 999));
    expect(st.commit(candle(3, 12)).middle).toBeCloseTo(11, 12);
    expect(st.commit({ ...candle(4, 13), missing: true }).middle).toBeCloseTo(11, 12);
    expect(st.commit(candle(4, 13)).middle).toBeCloseTo(12, 12);
  });

  it("validate tham so", () => {
    expect(() => bollingerDef.create({ period: 0, stdDev: 2 })).toThrow(/period/);
    expect(() => bollingerDef.create({ period: 20, stdDev: -1 })).toThrow(/stdDev/);
  });
});
