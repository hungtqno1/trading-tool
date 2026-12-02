import { describe, expect, it } from "vitest";
import {
  HTF_RETENTION_DAYS,
  HTF_WARMUP_MIN_CLOSED,
  InMemoryHtfStore,
  htfTimeframeMinutes,
  htfTimeframeMs,
  htfToHistoryTimeframe,
  type HtfTimeframe,
} from "./index.js";
import type { Candle } from "./index.js";

function candle(ts: number, close: number, overrides: Partial<Candle> = {}): Candle {
  return {
    ts,
    o: close,
    h: close + 1,
    l: close - 1,
    c: close,
    v: 10,
    closed: true,
    ...overrides,
  };
}

const H1 = 3_600_000;

describe("htf-store — InMemoryHtfStore (V11-1b §3)", () => {
  it("CRUD theo (symbol, provider, tf): get loc dung khoang, sap xep tang dan", () => {
    const store = new InMemoryHtfStore();
    expect(
      store.save("XAUUSD", "twelvedata", "H1", [
        candle(3 * H1, 4002),
        candle(1 * H1, 4000),
        candle(2 * H1, 4001),
      ]),
    ).toBe(3);
    expect(store.get("XAUUSD", "twelvedata", "H1", 0, 10 * H1)).toHaveLength(3);
    expect(store.get("XAUUSD", "twelvedata", "H1", 0, 10 * H1).map((c) => c.ts)).toEqual([
      1 * H1,
      2 * H1,
      3 * H1,
    ]);
    expect(store.get("XAUUSD", "twelvedata", "H1", 2 * H1, 2 * H1)).toHaveLength(1);
    expect(store.latest("XAUUSD", "twelvedata", "H1")?.ts).toBe(3 * H1);
    expect(store.count("XAUUSD", "twelvedata", "H1")).toBe(3);
    expect(store.latest("XAUUSD", "twelvedata", "H4")).toBeNull();
    expect(store.count("XAUUSD", "twelvedata", "H4")).toBe(0);
  });

  it("provider khac khong ghi de: cung symbol/tf, 2 provider doc lap", () => {
    const store = new InMemoryHtfStore();
    store.save("XAUUSD", "twelvedata", "H1", [candle(1 * H1, 4000)]);
    store.save("XAUUSD", "alltick", "H1", [candle(1 * H1, 4001)]);
    expect(store.get("XAUUSD", "twelvedata", "H1", 0, 10 * H1)[0]?.c).toBe(4000);
    expect(store.get("XAUUSD", "alltick", "H1", 0, 10 * H1)[0]?.c).toBe(4001);
    expect(store.count("XAUUSD", "twelvedata", "H1")).toBe(1);
    expect(store.count("XAUUSD", "alltick", "H1")).toBe(1);
  });

  it("save ghi de theo khoa chinh; saveIfAbsent khong ghi de nen da co", () => {
    const store = new InMemoryHtfStore();
    store.save("XAUUSD", "twelvedata", "H1", [candle(1 * H1, 4000)]);
    expect(store.save("XAUUSD", "twelvedata", "H1", [candle(1 * H1, 4001)])).toBe(1);
    expect(store.get("XAUUSD", "twelvedata", "H1", 0, 10 * H1)[0]?.c).toBe(4001);
    expect(
      store.saveIfAbsent("XAUUSD", "twelvedata", "H1", [
        candle(1 * H1, 4999),
        candle(2 * H1, 4002),
      ]),
    ).toBe(1);
    expect(store.get("XAUUSD", "twelvedata", "H1", 0, 10 * H1).map((c) => c.c)).toEqual([
      4001, 4002,
    ]);
  });

  it("chi nhan nen da dong, khong missing (giong quy tac M1)", () => {
    const store = new InMemoryHtfStore();
    expect(
      store.save("XAUUSD", "twelvedata", "H1", [
        candle(1 * H1, 4000),
        candle(2 * H1, 4001, { closed: false }),
        candle(3 * H1, 4002, { missing: true }),
      ]),
    ).toBe(1);
    expect(store.count("XAUUSD", "twelvedata", "H1")).toBe(1);
  });

  it("prune theo tung khung dung han (§1.2); clear xoa dung symbol/provider/khung", () => {
    const store = new InMemoryHtfStore();
    store.save("XAUUSD", "twelvedata", "H1", [candle(1 * H1, 4000), candle(100 * H1, 4100)]);
    store.save("XAUUSD", "twelvedata", "H4", [candle(1 * H1, 4000)]);
    store.save("XAGUSD", "twelvedata", "H1", [candle(1 * H1, 30)]);
    expect(store.prune("H1", 50 * H1)).toBe(2);
    expect(store.count("XAUUSD", "twelvedata", "H1")).toBe(1);
    expect(store.count("XAUUSD", "twelvedata", "H4")).toBe(1);
    expect(store.count("XAGUSD", "twelvedata", "H1")).toBe(0);
    store.clear("XAUUSD", "twelvedata", "H1");
    expect(store.count("XAUUSD", "twelvedata", "H1")).toBe(0);
    expect(store.count("XAUUSD", "twelvedata", "H4")).toBe(1);
  });

  it("hang so khung: 600 nen warm-up; retention H1 1y / H4 2y / D1 5y; map history", () => {
    expect(HTF_WARMUP_MIN_CLOSED).toBe(600);
    expect(HTF_RETENTION_DAYS).toEqual({ H1: 365, H4: 730, D1: 1825 });
    expect(htfTimeframeMs("H1")).toBe(3_600_000);
    expect(htfTimeframeMs("H4")).toBe(14_400_000);
    expect(htfTimeframeMs("D1")).toBe(86_400_000);
    expect(htfTimeframeMinutes("H1")).toBe(60);
    expect(htfTimeframeMinutes("H4")).toBe(240);
    expect(htfTimeframeMinutes("D1")).toBe(1440);
    const tf: HtfTimeframe = "H1";
    expect(htfToHistoryTimeframe(tf)).toBe("1h");
    expect(htfToHistoryTimeframe("H4")).toBe("4h");
    expect(htfToHistoryTimeframe("D1")).toBe("1day");
  });
});
