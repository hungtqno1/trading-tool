import { describe, expect, it } from "vitest";
import { CandleAggregator } from "./candle-aggregator.js";
import type { Candle } from "./types.js";

const BASE = Date.UTC(2026, 10, 28, 0, 0, 0); // 00:00 UTC

function m1(i: number, o: number, h: number, l: number, c: number, v = 10): Candle {
  return { ts: BASE + i * 60_000, o, h, l, c, v, closed: true };
}

describe("CandleAggregator — gop M1 -> M9 (TC-01)", () => {
  it("moc mo nen theo UTC tu 00:00", () => {
    expect(CandleAggregator.bucketStart(BASE + 8 * 60_000, 9)).toBe(BASE);
    expect(CandleAggregator.bucketStart(BASE + 9 * 60_000, 9)).toBe(BASE + 9 * 60_000);
    expect(CandleAggregator.bucketStart(BASE + 17 * 60_000, 9)).toBe(BASE + 9 * 60_000);
    expect(CandleAggregator.bucketStart(BASE + 60 * 60_000, 9)).toBe(BASE + 54 * 60_000);
  });

  it("OHLC gop M9 dung (9 nen M1 -> 1 nen M9)", () => {
    const candles = [
      m1(0, 100, 102, 99, 101),
      m1(1, 101, 103, 100, 102),
      m1(2, 102, 102, 98, 99),
      m1(3, 99, 100, 97, 98),
      m1(4, 98, 105, 98, 104),
      m1(5, 104, 104, 101, 102),
      m1(6, 102, 103, 100, 101),
      m1(7, 101, 101, 99, 100),
      m1(8, 100, 106, 100, 105),
      m1(9, 105, 107, 104, 106), // bucket tiep theo
    ];
    const out = CandleAggregator.aggregate(candles, 9);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({ ts: BASE, o: 100, h: 106, l: 97, c: 105, v: 90, closed: true });
    expect(out[1]).toEqual({
      ts: BASE + 9 * 60_000,
      o: 105,
      h: 107,
      l: 104,
      c: 106,
      v: 10,
      closed: true,
    });
  });

  it("gop M1 -> M20 / M45 dung moc", () => {
    const candles = [m1(0, 1, 1, 1, 1), m1(19, 1, 1, 1, 1), m1(20, 1, 1, 1, 1)];
    expect(CandleAggregator.aggregate(candles, 20)).toHaveLength(2);
    expect(CandleAggregator.aggregate(candles, 45)).toHaveLength(1);
  });

  it("add() streaming: tra ve nen vua dong khi sang bucket moi", () => {
    const agg = new CandleAggregator(9);
    expect(agg.add(m1(0, 100, 101, 99, 100))).toBeNull();
    expect(agg.add(m1(1, 100, 102, 100, 101))).toBeNull();
    const done = agg.add(m1(9, 101, 101, 100, 101));
    expect(done).toEqual({ ts: BASE, o: 100, h: 102, l: 99, c: 101, v: 20, closed: true });
    expect(agg.currentCandle()?.ts).toBe(BASE + 9 * 60_000);
    expect(agg.currentCandle()?.closed).toBe(false);
    expect(agg.flush()?.closed).toBe(true);
    expect(agg.currentCandle()).toBeNull();
  });

  it("nem loi khi so phut khong hop le", () => {
    expect(() => new CandleAggregator(0)).toThrow();
    expect(() => new CandleAggregator(1.5)).toThrow();
    expect(() => CandleAggregator.aggregate([m1(0, 1, 1, 1, 1)], 0)).toThrow();
  });
});

describe("CandleAggregator — volumeKind duoc giu lai khi gop (V11-1)", () => {
  function m1vk(minute: number, volumeKind: Candle["volumeKind"]): Candle {
    return { ...m1(minute, 100, 101, 99, 100), volumeKind };
  }

  it("aggregate() lay volumeKind cua nen dau tien trong bucket", () => {
    const out = CandleAggregator.aggregate(
      [m1vk(0, "exchange"), m1vk(1, "tick"), m1vk(2, "exchange")],
      9,
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.volumeKind).toBe("exchange");
  });

  it("aggregate() khong co volumeKind nao -> undefined", () => {
    const out = CandleAggregator.aggregate([m1(0, 100, 101, 99, 100), m1(1, 100, 101, 99, 100)], 9);
    expect(out[0]?.volumeKind).toBeUndefined();
  });

  it("add() streaming: nen dong giu volumeKind cua nen dau tien", () => {
    const agg = new CandleAggregator(9);
    agg.add(m1vk(0, "tick"));
    agg.add(m1vk(1, "exchange"));
    const done = agg.add(m1(9, 101, 101, 100, 101));
    expect(done?.volumeKind).toBe("tick");
  });
});
