import { describe, expect, it } from "vitest";
import { computeAtr } from "./index.js";
import type { Candle } from "./index.js";

function candle(ts: number, o: number, h: number, l: number, c: number): Candle {
  return { ts, o, h, l, c, v: 0, closed: true };
}

describe("computeAtr — ATR Wilder thuan (V11-1b §8)", () => {
  it("chua du period+1 nen thi null", () => {
    const candles = [candle(0, 100, 101, 99, 100), candle(1, 100, 102, 98, 101)];
    expect(computeAtr(candles, 14)).toBeNull();
    expect(computeAtr([], 14)).toBeNull();
  });

  it("period 2, tinh tay: TR = max(h-l, |h-prevC|, |l-prevC|); seed = TB 2 TR dau", () => {
    // Nen 1: c=100. Nen 2: h=102,l=98 -> TR = max(4, 2, 2) = 4.
    // Nen 3: h=105,l=101, prevC=101 -> TR = max(4, 4, 0) = 4.
    // Seed ATR = (4+4)/2 = 4.
    const candles = [
      candle(0, 100, 101, 99, 100),
      candle(1, 100, 102, 98, 101),
      candle(2, 101, 105, 101, 104),
    ];
    expect(computeAtr(candles, 2)).toBe(4);
    // Nen 4: h=110,l=103, prevC=104 -> TR = max(7, 6, 1) = 7.
    // Wilder: ATR = (4*1 + 7)/2 = 5,5.
    expect(computeAtr([...candles, candle(3, 104, 110, 103, 108)], 2)).toBe(5.5);
  });

  it("period 14: seed = TB 14 TR dau; lam muot Wilder sau do", () => {
    // Chuoi don gian: moi nen h-l = 10, dong bang gia mo nen truoc
    // -> TR = 10 moi nen -> ATR = 10 on dinh.
    const flat: Candle[] = [];
    for (let i = 0; i < 20; i++) {
      flat.push(candle(i, 100 + i, 105 + i, 95 + i, 100 + i));
    }
    expect(computeAtr(flat, 14)).toBe(10);
    // 1 nen bien dong lon o cuoi: TR = 30 -> ATR = (10*13 + 30)/14.
    const spike = [...flat, candle(20, 119, 134, 104, 119)];
    expect(computeAtr(spike, 14)).toBeCloseTo((10 * 13 + 30) / 14, 9);
  });

  it("period khong hop le thi throw", () => {
    expect(() => computeAtr([candle(0, 1, 2, 0, 1)], 0)).toThrow();
    expect(() => computeAtr([candle(0, 1, 2, 0, 1)], 1.5)).toThrow();
  });
});
