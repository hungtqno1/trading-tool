import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { rsiDef } from "./rsi.js";

const BASE = Date.UTC(2026, 10, 27);
const DEFAULTS = { period: 14, overbought: 70, oversold: 30, signalMa: 9 };

function candle(i: number, c: number): Candle {
  return { ts: BASE + (i - 1) * 60_000, o: c, h: c + 1, l: c - 1, c, v: 100, closed: true };
}

describe("RSI", () => {
  it("gia tri tinh tay: RSI(3), MA(2) tren [10,11,10,12,11,13]", () => {
    const st = rsiDef.create({ period: 3, overbought: 70, oversold: 30, signalMa: 2 });
    const out = [10, 11, 10, 12, 11, 13].map((c, i) => st.commit(candle(i + 1, c)));
    expect(out[0]).toEqual({ value: null, ma: null });
    expect(out[1]).toEqual({ value: null, ma: null });
    expect(out[2]).toEqual({ value: null, ma: null });
    // Nen 4: avgG=1, avgL=1/3, RS=3 -> 75; chua du MA.
    expect(out[3]?.value).toBeCloseTo(75, 9);
    expect(out[3]?.ma).toBeNull();
    // Nen 5: avgG=2/3, avgL=5/9, RS=1.2 -> 54.5454...; MA=(75+54.5454)/2.
    expect(out[4]?.value).toBeCloseTo(54.54545454545455, 9);
    expect(out[4]?.ma).toBeCloseTo(64.77272727272727, 9);
    // Nen 6: avgG=10/9, avgL=10/27, RS=3 -> 75.
    expect(out[5]?.value).toBeCloseTo(75, 9);
    expect(out[5]?.ma).toBeCloseTo(64.77272727272727, 9);
  });

  it("truong hop bien: chi tang -> 100; chi giam -> 0; phang -> 50", () => {
    const mk = () => rsiDef.create({ period: 3, overbought: 70, oversold: 30, signalMa: 2 });
    const up = mk();
    let lastUp: Record<string, number | null> = { value: null, ma: null };
    [10, 11, 12, 13].forEach((c, i) => {
      lastUp = up.commit(candle(i + 1, c));
    });
    expect(lastUp.value).toBeCloseTo(100, 12);
    const down = mk();
    let lastDown: Record<string, number | null> = { value: null, ma: null };
    [13, 12, 11, 10].forEach((c, i) => {
      lastDown = down.commit(candle(i + 1, c));
    });
    expect(lastDown.value).toBeCloseTo(0, 12);
    const flat = mk();
    let lastFlat: Record<string, number | null> = { value: null, ma: null };
    [10, 10, 10, 10].forEach((c, i) => {
      lastFlat = flat.commit(candle(i + 1, c));
    });
    expect(lastFlat.value).toBeCloseTo(50, 12);
  });

  it("warmup mac dinh 15; value tu nen 15, ma tu nen 23", () => {
    expect(rsiDef.warmup(DEFAULTS)).toBe(15);
    const st = rsiDef.create(DEFAULTS);
    const rising = Array.from({ length: 25 }, (_, i) => candle(i + 1, 10 + i));
    const out = rising.map((c) => st.commit(c));
    expect(out[13]?.value).toBeNull();
    expect(out[14]?.value).toBeCloseTo(100, 9);
    expect(out[21]?.ma).toBeNull();
    expect(out[22]?.ma).toBeCloseTo(100, 9);
  });

  it("update khong lam sai commit; nen missing duoc bo qua", () => {
    const st = rsiDef.create({ period: 3, overbought: 70, oversold: 30, signalMa: 2 });
    [10, 11, 10, 12].forEach((c, i) => st.commit(candle(i + 1, c)));
    st.update(candle(5, 999));
    expect(st.commit(candle(5, 11)).value).toBeCloseTo(54.54545454545455, 9);
    expect(st.commit({ ...candle(6, 13), missing: true }).value).toBeCloseTo(54.54545454545455, 9);
    expect(st.commit(candle(6, 13)).value).toBeCloseTo(75, 9);
  });

  it("validate tham so", () => {
    expect(() => rsiDef.create({ period: 0, overbought: 70, oversold: 30, signalMa: 9 })).toThrow(
      /period/,
    );
    expect(() => rsiDef.create({ period: 14, overbought: 70, oversold: 30, signalMa: 0 })).toThrow(
      /signalMa/,
    );
    expect(() => rsiDef.create({ period: 14, overbought: 30, oversold: 70, signalMa: 9 })).toThrow(
      /oversold/,
    );
  });
});
