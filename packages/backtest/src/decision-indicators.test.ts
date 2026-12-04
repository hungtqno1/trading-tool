import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CandleAggregator, type Candle } from "@goldpulse/core";
import { computeIndicatorSeries, getDef } from "@goldpulse/indicators";
import type { IndicatorDef } from "@goldpulse/core";
import { DECISION_ENTRY_WARMUP_CANDLES, DecisionIndicatorBuilder } from "./decision-indicators.js";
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
