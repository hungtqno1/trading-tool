import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { atrDef } from "./atr.js";

const BASE = Date.UTC(2026, 10, 27);

function candle(i: number, o: number, h: number, l: number, c: number): Candle {
  return { ts: BASE + (i - 1) * 60_000, o, h, l, c, v: 100, closed: true };
}

// Quy uoc ADR-0004: TR chi ton tai tu nen 2; seed ATR(N) = trung binh N TR
// dau (nen 2..N+1); ATR khac null tu nen N+1.
describe("ATR", () => {
  it("gia tri tinh tay: ATR(3), TR nen 2..4 = 4,3,4 -> seed 11/3 o nen 4, roi 28/9", () => {
    const st = atrDef.create({ period: 3 });
    const candles = [
      candle(1, 10, 11, 9, 10),
      candle(2, 10, 14, 12, 13),
      candle(3, 13, 12, 10, 11),
      candle(4, 11, 15, 13, 14),
      candle(5, 14, 16, 14, 15),
    ];
    const out = candles.map((c) => st.commit(c));
    expect(out[0]?.value).toBeNull();
    expect(out[1]?.value).toBeNull();
    expect(out[2]?.value).toBeNull();
    // TR: nen 2 = 4, nen 3 = 3, nen 4 = 4 -> seed (4+3+4)/3 = 11/3.
    expect(out[3]?.value).toBeCloseTo(11 / 3, 12);
    // TR5 = 2 -> (11/3*2+2)/3 = 28/9.
    expect(out[4]?.value).toBeCloseTo(28 / 9, 12);
  });

  it("TR bang nhau thi ATR khong doi; warmup = period + 1", () => {
    expect(atrDef.warmup({ period: 14 })).toBe(15);
    const st = atrDef.create({ period: 3 });
    const out = [10, 11, 12, 13, 14].map((c, i) => st.commit(candle(i + 1, c, c + 1, c - 1, c)));
    expect(out[2]?.value).toBeNull();
    expect(out[3]?.value).toBeCloseTo(2, 12);
    expect(out[4]?.value).toBeCloseTo(2, 12);
  });

  it("period 1: null o nen 1, value = TR tung nen tu nen 2", () => {
    const st = atrDef.create({ period: 1 });
    expect(st.commit(candle(1, 10, 11, 9, 10)).value).toBeNull();
    expect(st.commit(candle(2, 10, 14, 12, 13)).value).toBeCloseTo(4, 12);
    expect(st.commit(candle(3, 13, 12, 10, 11)).value).toBeCloseTo(3, 12);
  });

  it("update khong lam sai commit; nen missing duoc bo qua", () => {
    const st = atrDef.create({ period: 3 });
    st.commit(candle(1, 10, 11, 9, 10));
    st.commit(candle(2, 10, 14, 12, 13));
    st.update(candle(3, 13, 20, 10, 11));
    expect(st.commit(candle(3, 13, 12, 10, 11)).value).toBeNull();
    expect(st.commit({ ...candle(4, 11, 15, 13, 14), missing: true }).value).toBeNull();
    expect(st.commit(candle(4, 11, 15, 13, 14)).value).toBeCloseTo(11 / 3, 12);
  });

  it("validate tham so", () => {
    expect(() => atrDef.create({ period: 0 })).toThrow(/period/);
    expect(() => atrDef.create({ period: 2.5 })).toThrow(/period/);
  });
});
