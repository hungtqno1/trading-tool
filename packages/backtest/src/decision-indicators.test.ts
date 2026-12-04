import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CandleAggregator, type Candle } from "@goldpulse/core";
import { computeIndicatorSeries, getDef } from "@goldpulse/indicators";
import type { IndicatorDef } from "@goldpulse/core";
import {
  DECISION_ENTRY_WARMUP_CANDLES,
  DecisionIndicatorBuilder,
  emaOfSeries,
} from "./decision-indicators.js";
import { DEFAULT_DECISION_WEIGHTS } from "./scoring.js";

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

const REGIMES = ["UPTREND", "DOWNTREND", "RANGE", "HIGH_VOLATILITY", "UNCERTAIN"] as const;

describe("DecisionIndicatorBuilder", () => {
  it("snapshot tai nen cuoi khop truc tiep voi computeIndicatorSeries (EMA50) + khong look-ahead", () => {
    const m1 = loadFixture();
    const entryBars = CandleAggregator.aggregate(m1, 15);
    expect(entryBars).toHaveLength(96);
    const builder = new DecisionIndicatorBuilder({
      symbol: "XAUUSD",
      entryTfMinutes: 15,
      weights: DEFAULT_DECISION_WEIGHTS,
      volumeKind: "tick",
      spread: null,
    });
    builder.prepare(entryBars, {});
    expect(builder.barCount).toBe(96);

    const snap = builder.snapshotAt(95);
    const last = entryBars[95] as Candle;
    expect(snap.scoreInput.close).toBe(last.c);
    expect(snap.scoreInput.low).toBe(last.l);
    expect(snap.scoreInput.closedCandles).toHaveLength(15);
    expect(snap.scoreInput.closedCandles[14]?.c).toBe(last.c);
    // Khop truc tiep: EMA50 tai chi so 95 = gia tri series tinh doc lap.
    const emaDef = getDef("ema") as IndicatorDef<Record<string, number | string>> | undefined;
    expect(emaDef).toBeDefined();
    if (emaDef === undefined) return;
    const ema50Series = computeIndicatorSeries(emaDef, { period: 50 }, entryBars);
    expect(snap.scoreInput.ema50).toBe(ema50Series[95]?.values["value"] ?? null);
    expect(snap.scoreInput.ema200).toBeNull(); // 96 nen < warmup EMA200
    expect(snap.atr14).not.toBeNull();
    expect(snap.swingHigh).not.toBeNull();
    expect(snap.swingLow).not.toBeNull();
    expect((snap.swingHigh as number) >= (snap.swingLow as number)).toBe(true);
    expect(REGIMES).toContain(snap.entryRegime);
    expect(snap.setupRegime === null || REGIMES.includes(snap.setupRegime)).toBe(true);
    expect(snap.trendRegime === null || REGIMES.includes(snap.trendRegime)).toBe(true);
    expect(Array.isArray(snap.zonesBuy)).toBe(true);
    expect(Array.isArray(snap.zonesSell)).toBe(true);
  });

  it("warmupReady = false khi chua du 200 nen entry (96 nen M15)", () => {
    const m1 = loadFixture();
    const entryBars = CandleAggregator.aggregate(m1, 15);
    const builder = new DecisionIndicatorBuilder({
      symbol: "XAUUSD",
      entryTfMinutes: 15,
      weights: DEFAULT_DECISION_WEIGHTS,
      volumeKind: "tick",
      spread: null,
    });
    builder.prepare(entryBars, {});
    expect(builder.snapshotAt(95).warmupReady).toBe(false);
    expect(builder.snapshotAt(95).scoreInput.warmupReady).toBe(false);
  });

  it("snapshotAt nem khi chua prepare / chi so ngoai pham vi", () => {
    const builder = new DecisionIndicatorBuilder({
      symbol: "XAUUSD",
      entryTfMinutes: 15,
      weights: DEFAULT_DECISION_WEIGHTS,
      volumeKind: "tick",
      spread: null,
    });
    expect(() => builder.snapshotAt(0)).toThrow(/prepare/);
    const m1 = loadFixture();
    const entryBars = CandleAggregator.aggregate(m1, 15);
    builder.prepare(entryBars, {});
    expect(() => builder.snapshotAt(-1)).toThrow(RangeError);
    expect(() => builder.snapshotAt(96)).toThrow(RangeError);
  });

  it("khung vao lenh khong hop le nem ngay o constructor", () => {
    expect(
      () =>
        new DecisionIndicatorBuilder({
          symbol: "XAUUSD",
          entryTfMinutes: 0,
          weights: DEFAULT_DECISION_WEIGHTS,
          volumeKind: "tick",
          spread: null,
        }),
    ).toThrow(/>= 1 phut/);
  });

  it("DECISION_ENTRY_WARMUP_CANDLES = 200 (giong realtime)", () => {
    expect(DECISION_ENTRY_WARMUP_CANDLES).toBe(200);
  });
});

/**
 * emaOfSeries — L-02 QC PR3: mirror ham private engine.ts, test truc
 * tiep bang gia tri tinh tay (seed SMA + k = 2/(period+1) + live +
 * cua so 200). Backstop TC-36 so replay vs backtest (ca 2 qua builder)
 * nen khong kiem duoc mirror — test nay la bang chung mirror dung.
 */
describe("emaOfSeries (mirror engine.ts)", () => {
  it("seed = SMA(period) khi dung period gia tri", () => {
    expect(emaOfSeries([10, 20, 30], 3, null)).toBe(20);
  });

  it("k = 2/(period+1) ap cho gia tri tiep theo", () => {
    // seed SMA(10,20,30) = 20; k = 0,5; ema = 40*0,5 + 20*0,5 = 30.
    expect(emaOfSeries([10, 20, 30, 40], 3, null)).toBe(30);
  });

  it("live ap 1 buoc EMA nua ma khong doi committed", () => {
    // ema committed = 30; live 50: 50*0,5 + 30*0,5 = 40.
    expect(emaOfSeries([10, 20, 30, 40], 3, 50)).toBe(40);
    // live null = khong ap them buoc nao.
    expect(emaOfSeries([10, 20, 30, 40], 3, null)).toBe(30);
  });

  it("EMA20: seed SMA(1..20) = 10,5; gia tri 21 -> 11,5", () => {
    const committed = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(emaOfSeries(committed, 20, null)).toBe(10.5);
    expect(emaOfSeries([...committed, 21], 20, null)).toBeCloseTo(11.5, 10);
  });

  it("null khi chua du period gia tri da dong", () => {
    expect(emaOfSeries([10, 20], 3, null)).toBeNull();
    expect(emaOfSeries([], 3, null)).toBeNull();
    expect(emaOfSeries([10, 20, 30], 3, 999)).not.toBeNull();
  });

  it("bo qua null/NaN/Infinity trong committed", () => {
    expect(emaOfSeries([10, null, 20, 30], 3, null)).toBe(20);
    expect(emaOfSeries([10, Number.NaN, 20, 30], 3, null)).toBe(20);
    expect(emaOfSeries([10, Number.POSITIVE_INFINITY, 20, 30], 3, null)).toBe(20);
    // Khong du gia tri huu han -> null.
    expect(emaOfSeries([10, null, 20], 3, null)).toBeNull();
  });

  it("cua so 200 gia tri gan nhat: gia tri cu hon khong anh huong seed", () => {
    // 1 gia tri 0 + 200 gia tri 10: cua so 200 = toan 10 -> seed 10.
    const committed = [0, ...Array.from({ length: 200 }, () => 10)];
    expect(emaOfSeries(committed, 3, null)).toBe(10);
  });

  it("period khong hop le -> null", () => {
    expect(emaOfSeries([10, 20, 30], 0, null)).toBeNull();
    expect(emaOfSeries([10, 20, 30], 2.5, null)).toBeNull();
  });
});
