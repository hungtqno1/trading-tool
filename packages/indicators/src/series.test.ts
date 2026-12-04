import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Candle, IndicatorDef } from "@goldpulse/core";
import { getDef, INDICATOR_DEFS } from "./defs.js";
import { computeIndicatorSeries, createIndicatorEngine } from "./series.js";

/** Doc fixture CSV 1 ngay (1440 nen M1) — chi dung trong test Node. */
function loadFixture(): Candle[] {
  const raw = readFileSync(
    new URL("../../../fixtures/xauusd_m1_1day.csv", import.meta.url),
    "utf-8",
  );
  const lines = raw.split(/\r?\n/).filter((l) => l.trim() !== "" && !l.startsWith("ts,"));
  return lines.map((line) => {
    const [ts, o, h, l, c, v] = line.split(",").map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    return { ts, o, h, l, c, v, closed: true };
  });
}

function seqCandles(n: number, startTs = 1_700_000_000_000): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < n; i++) {
    const c = 100 + i;
    out.push({ ts: startTs + i * 60_000, o: c, h: c + 1, l: c - 1, c, v: 10, closed: true });
  }
  return out;
}

describe("computeIndicatorSeries", () => {
  it("khop truc tiep voi def (SMA 30 nen, commit tung nen)", () => {
    const def = getDef("sma") as IndicatorDef<Record<string, number | string>> | undefined;
    expect(def).toBeDefined();
    if (!def) return;
    const candles = seqCandles(30);
    const series = computeIndicatorSeries(def, { period: 20 }, candles);
    expect(series).toHaveLength(30);
    // Do chieu bang cach chay def thu cong
    const state = def.create({ period: 20 });
    const expected = candles.map((c) => state.commit(c));
    for (let i = 0; i < 30; i++) {
      expect(series[i]?.time).toBe(candles[i]?.ts);
      expect(series[i]?.values).toEqual(expected[i]);
    }
    // 19 nen dau null (chua du warmup 20), nen 20 tro di co gia tri
    expect(series.slice(0, 19).every((p) => p.values["value"] === null)).toBe(true);
    expect(series[19]?.values["value"]).toBeCloseTo(109.5, 10);
  });

  it("nen cuoi chua dong dung update (khong commit) — khop voi chay update thu cong", () => {
    const def = getDef("ema") as IndicatorDef<Record<string, number | string>> | undefined;
    expect(def).toBeDefined();
    if (!def) return;
    const candles = seqCandles(30);
    const last = candles[candles.length - 1];
    if (last) last.closed = false;
    const series = computeIndicatorSeries(def, { period: 21 }, candles);
    expect(series).toHaveLength(30);
    // Chay thu cong: commit 29 nen dau, update nen cuoi
    const state = def.create({ period: 21 });
    const expected: Record<string, number | null>[] = [];
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      if (!c) continue;
      expected.push(i === candles.length - 1 ? state.update(c) : state.commit(c));
    }
    for (let i = 0; i < 30; i++) {
      expect(series[i]?.values).toEqual(expected[i]);
    }
    // update khong ghi de trang thai: goi lai cho ket qua giong het
    const again = computeIndicatorSeries(def, { period: 21 }, candles);
    expect(again).toEqual(series);
  });

  it("nen missing khong lam lech chuoi: van 1 diem / nen", () => {
    const def = getDef("sma") as IndicatorDef<Record<string, number | string>> | undefined;
    expect(def).toBeDefined();
    if (!def) return;
    const candles = seqCandles(25);
    const missing = candles[10];
    if (missing) missing.missing = true;
    const series = computeIndicatorSeries(def, { period: 20 }, candles);
    expect(series).toHaveLength(25);
    expect(series.map((p) => p.time)).toEqual(candles.map((c) => c.ts));
  });

  it("ca 21 def chay duoc tren fixture 1 ngay (1440 nen) khong throw", () => {
    const fixture = loadFixture();
    expect(fixture).toHaveLength(1440);
    expect(INDICATOR_DEFS).toHaveLength(21);
    for (const def of INDICATOR_DEFS) {
      const typed = def as IndicatorDef<Record<string, number | string>>;
      const series = computeIndicatorSeries(
        typed,
        def.defaults as Record<string, number | string>,
        fixture,
      );
      expect(series).toHaveLength(1440);
      expect(series[0]?.time).toBe(fixture[0]?.ts);
      expect(series[1439]?.time).toBe(fixture[1439]?.ts);
    }
  });

  it("mang rong tra rong", () => {
    const def = getDef("sma") as IndicatorDef<Record<string, number | string>> | undefined;
    expect(def).toBeDefined();
    if (!def) return;
    expect(computeIndicatorSeries(def, { period: 20 }, [])).toEqual([]);
  });
});

describe("createIndicatorEngine (tang dan)", () => {
  it("advance 1 lan khop computeIndicatorSeries (SMA + MACD da output)", () => {
    const fixture = loadFixture();
    for (const id of ["sma", "macd", "bollinger"]) {
      const def = getDef(id) as IndicatorDef<Record<string, number | string>> | undefined;
      expect(def).toBeDefined();
      if (!def) continue;
      const engine = createIndicatorEngine(def, def.defaults as Record<string, number | string>);
      const { points } = engine.advance(fixture);
      const expected = computeIndicatorSeries(
        def,
        def.defaults as Record<string, number | string>,
        fixture,
      );
      expect(points).toEqual(expected);
    }
  });

  it("advance tang dan chi tra diem moi, gia tri khop tinh lai toan bo", () => {
    const def = getDef("ema") as IndicatorDef<Record<string, number | string>> | undefined;
    expect(def).toBeDefined();
    if (!def) return;
    const params = { period: 21 };
    const engine = createIndicatorEngine(def, params);
    const candles = seqCandles(30);
    const first = engine.advance(candles.slice(0, 20));
    expect(first.points).toHaveLength(20);
    expect(first.committedThrough).toBe(candles[19]?.ts);
    // Them 5 nen dong + 1 nen dang chay
    const running: Candle = { ...candles[25]!, closed: false };
    const second = engine.advance([...candles.slice(0, 25), running]);
    expect(second.points).toHaveLength(6); // 5 commit + 1 update
    expect(second.committedThrough).toBe(candles[24]?.ts);
    // Dong nen dang chay, them nen dang chay moi (khong trung ts)
    running.closed = true;
    const running2: Candle = { ...candles[26]!, closed: false };
    const third = engine.advance([...candles.slice(0, 25), running, running2]);
    expect(third.points).toHaveLength(2); // 1 commit + 1 update
    // Gia tri cuoi khop voi tinh lai toan bo
    const all = [...candles.slice(0, 25), running, running2];
    const expected = computeIndicatorSeries(def, params, all);
    expect(third.points[0]?.values).toEqual(expected[25]?.values);
    expect(third.points[1]?.values).toEqual(expected[26]?.values);
  });

  it("update nen dang chay khong commit: dong sau cho gia tri giong commit", () => {
    const def = getDef("rsi") as IndicatorDef<Record<string, number | string>> | undefined;
    expect(def).toBeDefined();
    if (!def) return;
    const params = def.defaults as Record<string, number | string>;
    const engine = createIndicatorEngine(def, params);
    const candles = seqCandles(30);
    const running: Candle = { ...candles[29]!, closed: false };
    engine.advance([...candles.slice(0, 29), running]);
    // Cap nhat nen dang chay 2 lan (gia doi), moi lan chi tra 1 diem update
    const upd1 = engine.advance([...candles.slice(0, 29), { ...running, c: 135, h: 136, l: 134 }]);
    expect(upd1.points).toHaveLength(1);
    expect(upd1.committedThrough).toBe(candles[28]?.ts);
    const closed = { ...running, c: 135, h: 136, l: 134, closed: true };
    const upd2 = engine.advance([...candles.slice(0, 29), closed]);
    expect(upd2.points).toHaveLength(1);
    const expected = computeIndicatorSeries(def, params, [...candles.slice(0, 29), closed]);
    expect(upd2.points[0]?.values).toEqual(expected[29]?.values);
  });

  it("patch lich su: reset va tra toan bo diem khop tinh lai", () => {
    const def = getDef("sma") as IndicatorDef<Record<string, number | string>> | undefined;
    expect(def).toBeDefined();
    if (!def) return;
    const params = { period: 20 };
    const engine = createIndicatorEngine(def, params);
    const candles = seqCandles(30);
    engine.advance(candles);
    const patched = candles.map((c, i) =>
      i === 10 ? { ...c, c: c.c + 50, h: c.h + 50, o: c.o + 50 } : { ...c },
    );
    const again = engine.advance(patched);
    expect(again.points).toHaveLength(30); // reset -> tra toan bo
    expect(again.points).toEqual(computeIndicatorSeries(def, params, patched));
  });

  it("advance 1 nen moi nhanh (duong tick live/demo)", () => {
    const fixture = loadFixture();
    const ids = [
      "sma",
      "ema",
      "ema-cloud",
      "bollinger",
      "rsi",
      "macd",
      "adx",
      "atr",
      "supertrend",
      "stochastic",
    ];
    // Khang dinh tinh chat O(1) cua advance() bang DEM CONG VIEC, khong
    // do dong ho: truoc day test do performance.now() va khang dinh
    // < 50 ms — chay le duoi tai song song (tai hien 04/12: 2/8 lan chay
    // song song do duoc 50,85 ms va 68,65 ms, trong khi chay rieng chi
    // ~2 ms). Ngan sach 50 ms la yeu cau khoang tick demo (NFR-01),
    // khong the khang dinh tin cay bang dong ho trong lan chay test
    // song song — thay bang dem: 1 nen moi chi duoc update 1 lan,
    // khong commit lai lich su. Neu advance() hoi quy ve tinh lai toan
    // bo, moi engine se commit ~1441 nen thay vi 0.
    const counters = ids.map(() => ({ commits: 0, updates: 0 }));
    const engines = ids.map((id, i) => {
      const def = getDef(id) as IndicatorDef<Record<string, number | string>> | undefined;
      expect(def).toBeDefined();
      if (!def) return null;
      const counter = counters[i]!;
      const counting: IndicatorDef<Record<string, number | string>> = {
        ...def,
        create: (p) => {
          const state = def.create(p);
          return {
            update: (c) => {
              counter.updates += 1;
              return state.update(c);
            },
            commit: (c) => {
              counter.commits += 1;
              return state.commit(c);
            },
          };
        },
      };
      return createIndicatorEngine(counting, def.defaults as Record<string, number | string>);
    });
    for (const e of engines) e?.advance(fixture);
    // Reset bo dem sau khi nap lich su: chi dem cong viec cua 1 nen moi.
    for (const c of counters) {
      c.commits = 0;
      c.updates = 0;
    }
    const extra: Candle = {
      ts: (fixture[fixture.length - 1]?.ts ?? 0) + 60_000,
      o: 2650,
      h: 2651,
      l: 2649,
      c: 2650.5,
      v: 12,
      closed: false,
    };
    const all = [...fixture, extra];
    for (let i = 0; i < engines.length; i++) {
      const e = engines[i];
      const counter = counters[i]!;
      const def = getDef(ids[i]!) as IndicatorDef<Record<string, number | string>> | undefined;
      expect(def).toBeDefined();
      if (!e || !def) continue;
      const { points } = e.advance(all);
      // 1 nen moi dang chay: dung 1 diem update, khong commit nen nao.
      expect(counter.commits).toBe(0);
      expect(counter.updates).toBe(1);
      expect(points).toHaveLength(1);
      // Gia tri khop tinh lai toan bo.
      const expected = computeIndicatorSeries(
        def,
        def.defaults as Record<string, number | string>,
        all,
      );
      expect(points[0]?.values).toEqual(expected[expected.length - 1]?.values);
    }
  });
});
