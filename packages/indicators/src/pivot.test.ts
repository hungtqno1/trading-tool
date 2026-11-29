import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { pivotDef } from "./pivot.js";

const DAY1 = Date.UTC(2026, 10, 27);
const DAY2 = Date.UTC(2026, 10, 28);
const DAY3 = Date.UTC(2026, 10, 29);

function candle(ts: number, o: number, h: number, l: number, c: number): Candle {
  return { ts, o, h, l, c, v: 100, closed: true };
}
/** Lay phan tu chac chan ton tai (noUncheckedIndexedAccess bat buoc xu ly undefined). */
function at<T>(arr: readonly T[], i: number): T {
  const v = arr[i];
  if (v === undefined) throw new Error(`index ${i} out of range`);
  return v;
}

// Ngay 1: H=14, L=9, close cuoi 13 -> P=12, R1=15, S1=10, R2=17, S2=7, R3=20, S3=5.
const DAY1_CANDLES = [
  candle(DAY1, 10, 11, 9, 10),
  candle(DAY1 + 60_000, 10, 14, 12, 13),
  candle(DAY1 + 120_000, 13, 13, 10, 13),
];
// Ngay 2: H=20, L=15, close cuoi 18 -> P=53/3, R1=2P-15, S1=2P-20, ...
const DAY2_CANDLES = [candle(DAY2, 16, 20, 15, 18), candle(DAY2 + 60_000, 18, 19, 16, 18)];

describe("Pivot Points", () => {
  it("ngay dau toan null; tu nen dau ngay 2 muc = ngay 1, khong doi trong ngay", () => {
    const st = pivotDef.create({ type: "classic", timeframe: "daily" });
    for (const c of DAY1_CANDLES) {
      expect(st.commit(c)).toEqual({
        p: null,
        r1: null,
        r2: null,
        r3: null,
        s1: null,
        s2: null,
        s3: null,
      });
    }
    const d2a = st.commit(at(DAY2_CANDLES, 0));
    expect(d2a).toEqual({ p: 12, r1: 15, r2: 17, r3: 20, s1: 10, s2: 7, s3: 5 });
    expect(st.commit(at(DAY2_CANDLES, 1))).toEqual(d2a);
  });

  it("ngay 3 dung H/L/C cua ngay 2", () => {
    const st = pivotDef.create({ type: "classic", timeframe: "daily" });
    for (const c of [...DAY1_CANDLES, ...DAY2_CANDLES]) st.commit(c);
    const p = 53 / 3;
    const d3 = st.commit(candle(DAY3, 18, 19, 17, 18));
    expect(d3.p).toBeCloseTo(p, 12);
    expect(d3.r1).toBeCloseTo(2 * p - 15, 12);
    expect(d3.s1).toBeCloseTo(2 * p - 20, 12);
    expect(d3.r2).toBeCloseTo(p + 5, 12);
    expect(d3.s2).toBeCloseTo(p - 5, 12);
    expect(d3.r3).toBeCloseTo(20 + 2 * (p - 15), 12);
    expect(d3.s3).toBeCloseTo(15 - 2 * (20 - p), 12);
  });

  it("warmup = 1; update tinh tam khong doi muc; nen missing khong doi ngay", () => {
    expect(pivotDef.warmup({ type: "classic", timeframe: "daily" })).toBe(1);
    const st = pivotDef.create({ type: "classic", timeframe: "daily" });
    for (const c of DAY1_CANDLES) st.commit(c);
    // Update voi nen ngay 2 (tam): thay muc ngay 1; commit that van dung muc do.
    expect(st.update(at(DAY2_CANDLES, 0)).p).toBeCloseTo(12, 12);
    expect(st.commit(at(DAY2_CANDLES, 0)).p).toBeCloseTo(12, 12);
    // Nen missing mang ts ngay 3: bo qua, muc ngay 2 van giu.
    expect(st.commit({ ...candle(DAY3, 18, 19, 17, 18), missing: true }).p).toBeCloseTo(12, 12);
    expect(st.commit(at(DAY2_CANDLES, 1)).p).toBeCloseTo(12, 12);
  });

  it("validate tham so: chi classic/daily", () => {
    expect(() => pivotDef.create({ type: "fibonacci", timeframe: "daily" })).toThrow(/classic/);
    expect(() => pivotDef.create({ type: "classic", timeframe: "weekly" })).toThrow(/daily/);
  });
});
