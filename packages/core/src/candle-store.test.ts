import { describe, expect, it } from "vitest";
import {
  InMemoryCandleStore,
  M1_RETENTION_DAYS,
  M1_RETENTION_MS,
  retentionCutoff,
} from "./candle-store.js";
import type { Candle } from "./types.js";

const MIN = 60_000;
const T0 = Date.UTC(2026, 10, 30, 10, 0, 0); // thu Hai 30/11/2026 10:00 UTC

function candle(ts: number, price: number, closed = true): Candle {
  return { ts, o: price, h: price + 1, l: price - 1, c: price + 0.5, v: 10, closed };
}

function range(from: number, count: number, base = 4000): Candle[] {
  return Array.from({ length: count }, (_, i) => candle(from + i * MIN, base + i));
}

describe("InMemoryCandleStore — luu / doc M1", () => {
  it("save + get tra nen theo khoang, sap xep theo ts, ban sao khong anh huong store", () => {
    const store = new InMemoryCandleStore();
    const five = range(T0, 5);
    expect(store.save("XAUUSD", [...five].reverse())).toBe(5);
    const got = store.get("XAUUSD", T0, T0 + 4 * MIN);
    expect(got.map((c) => c.ts)).toEqual(five.map((c) => c.ts));
    expect(store.count("XAUUSD")).toBe(5);
    expect(store.symbols()).toEqual(["XAUUSD"]);
    got[0]!.c = 99999;
    expect(store.get("XAUUSD", T0, T0)[0]?.c).not.toBe(99999);
  });

  it("save trung ts thi ghi de (nen moi thang)", () => {
    const store = new InMemoryCandleStore();
    store.save("XAUUSD", [candle(T0, 4000)]);
    store.save("XAUUSD", [candle(T0, 4010)]);
    expect(store.count("XAUUSD")).toBe(1);
    expect(store.get("XAUUSD", T0, T0)[0]?.c).toBe(4010.5);
  });

  it("get ngoai khoang tra rong; symbol chua co tra rong", () => {
    const store = new InMemoryCandleStore();
    store.save("XAUUSD", range(T0, 3));
    expect(store.get("XAUUSD", T0 + 10 * MIN, T0 + 20 * MIN)).toEqual([]);
    expect(store.get("BTCUSDT", T0, T0 + 2 * MIN)).toEqual([]);
    expect(store.latest("BTCUSDT")).toBeNull();
  });

  it("latest tra nen moi nhat; clear xoa het symbol do", () => {
    const store = new InMemoryCandleStore();
    store.save("XAUUSD", range(T0, 3));
    store.save("BTCUSDT", range(T0, 2));
    expect(store.latest("XAUUSD")?.ts).toBe(T0 + 2 * MIN);
    store.clear("XAUUSD");
    expect(store.count("XAUUSD")).toBe(0);
    expect(store.latest("XAUUSD")).toBeNull();
    expect(store.count("BTCUSDT")).toBe(2);
  });
});

describe("findGaps — truy van khoang thieu", () => {
  it("phat hien gap giua, dau va cuoi khoang; gop cac phut thieu lien nhau", () => {
    const store = new InMemoryCandleStore();
    // Co phut 0, 3, 4, 7 trong khoang 0..9 -> thieu [1,2], [5,6], [8,9].
    const kept = [0, 3, 4, 7].map((i) => candle(T0 + i * MIN, 4000 + i));
    store.save("XAUUSD", kept);
    expect(store.findGaps("XAUUSD", T0, T0 + 9 * MIN)).toEqual([
      { from: T0 + 1 * MIN, to: T0 + 2 * MIN },
      { from: T0 + 5 * MIN, to: T0 + 6 * MIN },
      { from: T0 + 8 * MIN, to: T0 + 9 * MIN },
    ]);
  });

  it("khong co gap khi du lieu day du; store rong thi ca khoang la gap", () => {
    const store = new InMemoryCandleStore();
    store.save("XAUUSD", range(T0, 5));
    expect(store.findGaps("XAUUSD", T0, T0 + 4 * MIN)).toEqual([]);
    expect(store.findGaps("BTCUSDT", T0, T0 + 2 * MIN)).toEqual([{ from: T0, to: T0 + 2 * MIN }]);
  });
});

describe("prune — giu 180 ngay M1 (doc muc 10)", () => {
  it("M1_RETENTION_DAYS = 180", () => {
    expect(M1_RETENTION_DAYS).toBe(180);
    expect(M1_RETENTION_MS).toBe(180 * 86_400_000);
  });

  it("prune xoa nen cu hon cutoff, giu nen bang cutoff, tra so nen da xoa", () => {
    const store = new InMemoryCandleStore();
    const now = Date.UTC(2026, 10, 30, 12, 0, 0);
    const cutoff = retentionCutoff(now, 180);
    const oldTs = cutoff - MIN;
    store.save("XAUUSD", [candle(oldTs, 3900), candle(cutoff, 3950), candle(now, 4000)]);
    store.save("BTCUSDT", [candle(oldTs, 90000)]);
    expect(store.prune(cutoff)).toBe(2);
    expect(store.get("XAUUSD", oldTs, now).map((c) => c.ts)).toEqual([cutoff, now]);
    expect(store.count("BTCUSDT")).toBe(0);
  });

  it("retentionCutoff nem loi khi so ngay <= 0", () => {
    expect(() => retentionCutoff(Date.now(), 0)).toThrow();
  });
});

describe("getAggregated — nen khung gop tinh lai tu M1", () => {
  it("gop 10 nen M1 thanh 2 nen M5 khop OHLC; bo qua nen M1 chua dong", () => {
    const store = new InMemoryCandleStore();
    const m1 = range(T0, 10, 4000);
    const running = candle(T0 + 10 * MIN, 5000, false);
    store.save("XAUUSD", [...m1, running]);
    const m5 = store.getAggregated("XAUUSD", 5, T0, T0 + 10 * MIN);
    expect(m5).toHaveLength(2);
    expect(m5[0]?.ts).toBe(T0);
    expect(m5[0]?.o).toBe(4000);
    expect(m5[0]?.c).toBe(4004.5);
    expect(m5[1]?.ts).toBe(T0 + 5 * MIN);
    expect(m5[1]?.c).toBe(4009.5);
    // Nen dang chay (10:10) khong duoc gop vao.
    expect(m5[1]?.ts).not.toBe(T0 + 10 * MIN);
  });
});
