import { describe, expect, it } from "vitest";
import { toHeikinAshi } from "./heikin-ashi.js";
import type { Candle } from "./types.js";

function candle(ts: number, o: number, h: number, l: number, c: number, v = 10): Candle {
  return { ts, o, h, l, c, v, closed: true };
}

describe("toHeikinAshi", () => {
  it("tinh tay 3 nen (gia tri HA open/close/high/low)", () => {
    const input = [
      candle(0, 10, 12, 9, 11),
      candle(60_000, 11, 13, 10, 12),
      candle(120_000, 12, 12.5, 11, 11.5),
    ];
    const out = toHeikinAshi(input);
    expect(out).toHaveLength(3);
    // Nen 1: haClose = (10+12+9+11)/4 = 10.5; haOpen = (10+11)/2 = 10.5
    expect(out[0]).toMatchObject({ ts: 0, o: 10.5, h: 12, l: 9, c: 10.5 });
    // Nen 2: haClose = (11+13+10+12)/4 = 11.5; haOpen = (10.5+10.5)/2 = 10.5
    expect(out[1]).toMatchObject({ ts: 60_000, o: 10.5, h: 13, l: 10, c: 11.5 });
    // Nen 3: haClose = (12+12.5+11+11.5)/4 = 11.75; haOpen = (10.5+11.5)/2 = 11
    expect(out[2]).toMatchObject({ ts: 120_000, o: 11, h: 12.5, l: 11, c: 11.75 });
  });

  it("HA close luon bang trung binh (o+h+l+c)/4 cua nen goc", () => {
    const input = [
      candle(0, 100, 105, 98, 102),
      candle(60_000, 102, 103, 99, 100),
      candle(120_000, 100, 101, 97, 98),
      candle(180_000, 98, 110, 98, 109),
      candle(240_000, 109, 112, 108, 111),
    ];
    const out = toHeikinAshi(input);
    for (let i = 0; i < input.length; i++) {
      const src = input[i];
      const got = out[i];
      expect(src).toBeDefined();
      expect(got).toBeDefined();
      if (src && got) {
        expect(got.c).toBeCloseTo((src.o + src.h + src.l + src.c) / 4, 10);
        // HA high/low bao toan khoang gia goc: high >= h, low <= l
        expect(got.h).toBeGreaterThanOrEqual(src.h);
        expect(got.l).toBeLessThanOrEqual(src.l);
        // HA open cua nen sau = trung binh HA open/close nen truoc
        if (i > 0) {
          const prev = out[i - 1];
          if (prev) expect(got.o).toBeCloseTo((prev.o + prev.c) / 2, 10);
        }
      }
    }
  });

  it("giu nguyen ts, v, closed, missing, gapFilled; dau vao rong tra rong", () => {
    expect(toHeikinAshi([])).toEqual([]);
    const input: Candle[] = [
      { ts: 0, o: 10, h: 12, l: 9, c: 11, v: 7, closed: false, missing: true },
      { ts: 60_000, o: 11, h: 13, l: 10, c: 12, v: 3, closed: true, gapFilled: true },
    ];
    const out = toHeikinAshi(input);
    expect(out[0]).toMatchObject({ ts: 0, v: 7, closed: false, missing: true });
    expect(out[1]).toMatchObject({ ts: 60_000, v: 3, closed: true, gapFilled: true });
    // Khong doi mang goc
    expect(input[0]?.o).toBe(10);
  });
});
