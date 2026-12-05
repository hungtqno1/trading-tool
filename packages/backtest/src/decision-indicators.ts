/**
 * DecisionIndicatorBuilder — V11-5 §3.3 buoc 2.
 *
 * Chay Indicator Engine THAT tren nen lich su (tang dan theo tung nen
 * dong, khong look-ahead) de lap DecisionScoreInput cho ScoreFn — giong
 * he driver realtime (engine.ts runDecision) nhung tren nen da dong:
 * - Chi bao khung vao lenh: EMA 50/200/21/55, SuperTrend(10,3), ADX14,
 *   RSI14 + MA9, MACD(12,26,9), Stoch(14,3,3), ATR14, OBV, MFI14,
 *   Pivot classic daily, Bollinger(20,2) — cung def + params nhu realtime.
 * - Regime 3 khung (detectRegime): entry + setup/trend (HTF native,
 *   can theo gio dong thuc te — chi dung nen HTF da dong truoc moc dong
 *   nen entry).
 * - Vung order-block: tracker tang dan (displacementAtr 1,5 — giong realtime).
 *
 * Hieu nang: moi series chi bao chi tinh 1 LAN tren toan bo nen entry
 * (computeIndicatorSeries — cung duong commit tung nen nhu engine tang
 * dan), snapshotAt(i) chi doc gia tri tai chi so i + cua so truot nho
 * (15/100 nen). Khong goi lai series moi nen.
 *
 * Quy uoc: builder chi nhan nen DA DONG, sap theo ts tang dan (runner
 * dam bao; prepare() sap lai ban sao de chac chan). Nen HTF duoc gop tu
 * M1 bang CandleAggregator (can epoch — giong Hub) truoc khi dua vao day.
 */

import type { Candle } from "@goldpulse/core";
import {
  bollingerBandwidth,
  computeIndicatorSeries,
  createOrderBlockZoneTracker,
  getDef,
  ma9Rsi,
  percentileRank,
  rvol,
  type OrderBlockZone,
} from "@goldpulse/indicators";
import { detectRegime, type Regime } from "@goldpulse/regime";
import { mtfRequiredTimeframes, mtfRowFor } from "@goldpulse/mtf";
import type {
  DecisionPivotLevels,
  DecisionScoreInput,
  DecisionScoreWeights,
  DecisionVolumeKind,
  Regime as DecisionRegime,
} from "./scoring.js";

/** Nguong warm-up: entry >= 200 nen dong + HTF trong ma tran du 600 nen (giong realtime). */
export const DECISION_ENTRY_WARMUP_CANDLES = 200;
export const DECISION_HTF_WARMUP_CANDLES = 600;

function numOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function lastValue(
  points: readonly { values: Record<string, number | null> }[],
  index: number,
  key: string,
): number | null {
  const p = points[index];
  if (p === undefined) return null;
  return numOrNull(p.values[key]);
}

/**
 * Gia tri 1 output chi bao theo tung nen (tinh 1 lan o prepare) — de
 * snapshotAt chi doc cua so truot gioi han (100/200 gia tri cuoi) thay
 * vi xay lai mang tien to O(i) moi nen (O(n^2) tren toan bo lan chay).
 * Cac helper (percentileRank/ma9Rsi/rvol/emaOfSeries) chi nhin toi da
 * 100/200 gia tri cuoi nen slice gioi han cho ket qua BIT-IDENTICAL
 * voi truyen toan bo tien to.
 */
interface SeriesValues {
  atr: (number | null)[];
  rsi: (number | null)[];
  obv: (number | null)[];
  bbUpper: (number | null)[];
  bbMiddle: (number | null)[];
  bbLower: (number | null)[];
}

function seriesValues(series: SeriesSet): SeriesValues {
  const pick = (points: SeriesPoints, key: string): (number | null)[] =>
    points.map((p) => numOrNull(p.values[key]));
  return {
    atr: pick(series.atr, "value"),
    rsi: pick(series.rsi, "value"),
    obv: pick(series.obv, "value"),
    bbUpper: pick(series.bollinger, "upper"),
    bbMiddle: pick(series.bollinger, "middle"),
    bbLower: pick(series.bollinger, "lower"),
  };
}

/**
 * EMA tren 1 chuoi so — MIRROR ham emaOfSeries (private) trong
 * engine.ts: seed = SMA(period), k = 2/(period+1). Dung cho EMA20(OBV)
 * — OBV khong phai nen nen khong qua duoc IndicatorEngine.
 * `committed` = cac gia tri da dong (theo thu tu thoi gian); `live` =
 * gia tri cua nen dang chay (neu co). Seed lay SMA(period) cua `period`
 * gia tri dau tien trong cua so 200 gia tri gan nhat roi chay tiep.
 * Null khi chua du `period` gia tri da dong.
 *
 * Export de test truc tiep (L-02 QC PR3): mirror phai khop engine.ts
 * — test pin gia tri tinh tay (seed SMA + k + live + cua so 200).
 */
export function emaOfSeries(
  committed: readonly (number | null)[],
  period: number,
  live: number | null,
): number | null {
  if (!Number.isInteger(period) || period < 1) return null;
  const vals: number[] = [];
  for (const v of committed) {
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    vals.push(v);
  }
  const win = vals.slice(-200);
  if (win.length < period) return null;
  const k = 2 / (period + 1);
  let ema = 0;
  for (let i = 0; i < period; i++) ema += win[i] as number;
  ema /= period;
  for (let i = period; i < win.length; i++) {
    ema = (win[i] as number) * k + ema * (1 - k);
  }
  if (live !== null && Number.isFinite(live)) {
    ema = live * k + ema * (1 - k);
  }
  return ema;
}

type SeriesPoints = { time: number; values: Record<string, number | null> }[];

interface SeriesSet {
  ema50: SeriesPoints;
  ema200: SeriesPoints;
  ema21: SeriesPoints;
  ema55: SeriesPoints;
  supertrend: SeriesPoints;
  adx: SeriesPoints;
  rsi: SeriesPoints;
  macd: SeriesPoints;
  stoch: SeriesPoints;
  atr: SeriesPoints;
  obv: SeriesPoints;
  mfi: SeriesPoints;
  pivot: SeriesPoints;
  bollinger: SeriesPoints;
}

function computeSeries(
  defId: string,
  params: Record<string, number | string>,
  candles: readonly Candle[],
): SeriesPoints {
  const def = getDef(defId) as
    import("@goldpulse/core").IndicatorDef<Record<string, number | string>> | undefined;
  if (def === undefined) {
    throw new Error(`[decision-indicators] Khong co dinh nghia chi bao: ${defId}`);
  }
  return computeIndicatorSeries(def, params, candles);
}

function computeSeriesSet(candles: readonly Candle[]): SeriesSet {
  return {
    ema50: computeSeries("ema", { period: 50 }, candles),
    ema200: computeSeries("ema", { period: 200 }, candles),
    ema21: computeSeries("ema", { period: 21 }, candles),
    ema55: computeSeries("ema", { period: 55 }, candles),
    supertrend: computeSeries("supertrend", { atrPeriod: 10, multiplier: 3 }, candles),
    adx: computeSeries("adx", { period: 14, threshold: 20 }, candles),
    rsi: computeSeries("rsi", { period: 14, overbought: 70, oversold: 30, signalMa: 9 }, candles),
    macd: computeSeries("macd", { fast: 12, slow: 26, signal: 9 }, candles),
    stoch: computeSeries(
      "stochastic",
      { kPeriod: 14, dPeriod: 3, smooth: 3, overbought: 80, oversold: 20 },
      candles,
    ),
    atr: computeSeries("atr", { period: 14 }, candles),
    obv: computeSeries("obv", {}, candles),
    mfi: computeSeries("mfi", { period: 14 }, candles),
    pivot: computeSeries("pivot", { type: "classic", timeframe: "daily" }, candles),
    bollinger: computeSeries("bollinger", { period: 20, stdDev: 2 }, candles),
  };
}

/** Dau vao Regime detector cho 1 khung tai 1 chi so (mirror decisionRegimeInputs). */
function regimeAt(
  series: SeriesSet,
  values: SeriesValues,
  candles: readonly Candle[],
  index: number,
  spread: number | null,
): { regime: Regime; confidence: number | null; atr14: number | null } {
  const close = candles[index]?.c ?? null;
  const ema50 = lastValue(series.ema50, index, "value");
  const ema200 = lastValue(series.ema200, index, "value");
  const adx14 = lastValue(series.adx, index, "adx");
  const diPlus = lastValue(series.adx, index, "plusDi");
  const diMinus = lastValue(series.adx, index, "minusDi");
  const atr14 = lastValue(series.atr, index, "value");
  // percentileRank chi nhin 100 gia tri cuoi — slice gioi han la du.
  const atrPercentile = percentileRank(values.atr.slice(Math.max(0, index - 99), index + 1), 100);
  const bbStart = Math.max(0, index - 99);
  const bbBandwidths: (number | null)[] = [];
  for (let k = bbStart; k <= index; k++) {
    bbBandwidths.push(
      bollingerBandwidth(
        values.bbUpper[k] ?? null,
        values.bbMiddle[k] ?? null,
        values.bbLower[k] ?? null,
      ),
    );
  }
  const bbPercentile = percentileRank(bbBandwidths, 100);
  const { regime, confidence } = detectRegime({
    close,
    ema50,
    ema200,
    adx14,
    diPlus,
    diMinus,
    atrPercentile,
    bollingerBandwidthPercentile: bbPercentile,
    spread,
    atr14,
  });
  return { regime, confidence, atr14 };
}

/** Snapshot chi bao + regime tai 1 nen dong (de runner lap DecisionScoreInput + DecisionEvalInput). */
export interface DecisionIndicatorSnapshot {
  scoreInput: DecisionScoreInput;
  entryRegime: DecisionRegime;
  setupRegime: DecisionRegime | null;
  trendRegime: DecisionRegime | null;
  regimeConfidence: number | null;
  atr14: number | null;
  zonesBuy: readonly OrderBlockZone[];
  zonesSell: readonly OrderBlockZone[];
  pivot: DecisionPivotLevels | null;
  swingHigh: number | null;
  swingLow: number | null;
  warmupReady: boolean;
}

export interface DecisionIndicatorBuilderOptions {
  symbol: string;
  entryTfMinutes: number;
  weights: DecisionScoreWeights;
  volumeKind: DecisionVolumeKind;
  /** Spread (don vi gia); null = khong co du lieu spread (D-21). */
  spread: number | null;
}

export class DecisionIndicatorBuilder {
  private readonly symbol: string;
  private readonly entryTfMinutes: number;
  private readonly weights: DecisionScoreWeights;
  private readonly volumeKind: DecisionVolumeKind;
  private readonly spread: number | null;
  private readonly entryTfMs: number;

  private entryBars: Candle[] = [];
  private entrySeries: SeriesSet | null = null;
  private entryValues: SeriesValues | null = null;
  /** Nen HTF theo phut -> series tuong ung. */
  private readonly htfSeries = new Map<number, SeriesSet>();
  /** Nen HTF theo phut -> gia tri output chi bao theo tung nen. */
  private readonly htfValuesMap = new Map<number, SeriesValues>();
  /** Nen HTF theo phut -> danh sach nen. */
  private readonly htfBarsMap = new Map<number, readonly Candle[]>();
  /** Vung order-block sau moi nen entry (chi so = chi so nen). */
  private zonesByBar: { buy: OrderBlockZone[]; sell: OrderBlockZone[] }[] = [];
  /** Regime HTF da tinh (cache theo `${tf}:${chiSoNenHtf}`). */
  private readonly htfRegimeCache = new Map<
    string,
    { regime: Regime; confidence: number | null; atr14: number | null }
  >();

  constructor(opts: DecisionIndicatorBuilderOptions) {
    if (!Number.isInteger(opts.entryTfMinutes) || opts.entryTfMinutes < 1) {
      throw new Error(
        `[decision-indicators] Khung vao lenh phai la so nguyen >= 1 phut (nhan duoc ${opts.entryTfMinutes})`,
      );
    }
    this.symbol = opts.symbol;
    this.entryTfMinutes = opts.entryTfMinutes;
    this.weights = opts.weights;
    this.volumeKind = opts.volumeKind;
    this.spread = opts.spread;
    this.entryTfMs = opts.entryTfMinutes * 60_000;
  }

  /** So nen entry da nap. */
  get barCount(): number {
    return this.entryBars.length;
  }

  /**
   * Nap toan bo nen (chi tinh series 1 lan). `htfBars` map phut HTF ->
   * nen HTF da dong (gop tu M1, can epoch). Nen entry phai da dong.
   */
  prepare(
    entryBars: readonly Candle[],
    htfBars: Readonly<Record<number, readonly Candle[]>>,
  ): void {
    this.entryBars = [...entryBars].sort((a, b) => a.ts - b.ts);
    this.entrySeries = computeSeriesSet(this.entryBars);
    this.entryValues = seriesValues(this.entrySeries);
    this.htfSeries.clear();
    this.htfValuesMap.clear();
    this.htfBarsMap.clear();
    this.htfRegimeCache.clear();
    for (const [tf, bars] of Object.entries(htfBars)) {
      const tfMin = Number(tf);
      if (!Number.isInteger(tfMin) || tfMin < 1) continue;
      const sorted = [...bars].sort((a, b) => a.ts - b.ts);
      this.htfBarsMap.set(tfMin, sorted);
      const htfSeries = computeSeriesSet(sorted);
      this.htfSeries.set(tfMin, htfSeries);
      this.htfValuesMap.set(tfMin, seriesValues(htfSeries));
    }
    // Vung order-block: nap tung nen dong, ghi lai vung sau moi nen.
    const tracker = createOrderBlockZoneTracker({ displacementAtr: 1.5 });
    this.zonesByBar = [];
    for (const bar of this.entryBars) {
      tracker.add(bar);
      const z = tracker.zones();
      this.zonesByBar.push({ buy: [...z.buy], sell: [...z.sell] });
    }
  }

  /** Chi so nen HTF cuoi cung da dong truoc hoac tai moc dong nen entry (chi so i). */
  private htfIndexAt(tfMin: number, entryCloseTs: number): number {
    const bars = this.htfBarsMap.get(tfMin);
    if (bars === undefined || bars.length === 0) return -1;
    const tfMs = tfMin * 60_000;
    let idx = -1;
    for (let j = 0; j < bars.length; j++) {
      const bar = bars[j] as Candle;
      if (bar.ts + tfMs <= entryCloseTs) idx = j;
      else break;
    }
    return idx;
  }

  private htfRegimeAt(
    tfMin: number,
    entryCloseTs: number,
  ): {
    regime: Regime;
    confidence: number | null;
    atr14: number | null;
  } | null {
    const j = this.htfIndexAt(tfMin, entryCloseTs);
    if (j < 0) return null;
    const key = `${tfMin}:${j}`;
    const cached = this.htfRegimeCache.get(key);
    if (cached !== undefined) return cached;
    const series = this.htfSeries.get(tfMin);
    const values = this.htfValuesMap.get(tfMin);
    const bars = this.htfBarsMap.get(tfMin);
    if (series === undefined || values === undefined || bars === undefined) return null;
    const out = regimeAt(series, values, bars, j, this.spread);
    this.htfRegimeCache.set(key, out);
    return out;
  }

  /**
   * Snapshot tai nen entry dong thu i (0-based). Chi dung du lieu toi
   * nen i (khong look-ahead): moi gia tri deu lay tu series tai chi so
   * <= i, regime HTF chi dung nen HTF da dong truoc moc dong nen i.
   */
  snapshotAt(i: number): DecisionIndicatorSnapshot {
    const series = this.entrySeries;
    if (series === null || this.entryBars.length === 0) {
      throw new Error("[decision-indicators] Chua prepare() — goi prepare() truoc snapshotAt()");
    }
    if (!Number.isInteger(i) || i < 0 || i >= this.entryBars.length) {
      throw new RangeError(
        `[decision-indicators] Chi so nen khong hop le: ${i} (co ${this.entryBars.length} nen)`,
      );
    }
    const bar = this.entryBars[i] as Candle;
    const closeTs = bar.ts + this.entryTfMs;
    const closed = this.entryBars.slice(0, i + 1);
    const values = this.entryValues as SeriesValues;

    const ema50 = lastValue(series.ema50, i, "value");
    const ema200 = lastValue(series.ema200, i, "value");
    const ema21 = lastValue(series.ema21, i, "value");
    const ema55 = lastValue(series.ema55, i, "value");
    const supertrendDirRaw = lastValue(series.supertrend, i, "dir");
    const supertrendDirection =
      supertrendDirRaw === 1 ? "up" : supertrendDirRaw === -1 ? "down" : null;
    const adx14 = lastValue(series.adx, i, "adx");
    const diPlus = lastValue(series.adx, i, "plusDi");
    const diMinus = lastValue(series.adx, i, "minusDi");
    // Cac helper chi nhin cua so cuoi (9/20/100/200 gia tri) — slice
    // gioi han cho ket qua giong het truyen toan bo tien to (xem ghi
    // chu o SeriesValues). OBV lay cua so 250 de du 200 gia tri hop le
    // cho emaOfSeries (gia tri null chi co o vai nen dau).
    const rsi14 = values.rsi[i] ?? null;
    const ma9RsiValue = ma9Rsi(values.rsi.slice(Math.max(0, i - 8), i + 1));
    const macdHist = lastValue(series.macd, i, "histogram");
    const macdHistPrev = i >= 1 ? lastValue(series.macd, i - 1, "histogram") : null;
    const stochK = lastValue(series.stoch, i, "k");
    const stochD = lastValue(series.stoch, i, "d");
    const atr14 = values.atr[i] ?? null;
    const atrPercentile = percentileRank(values.atr.slice(Math.max(0, i - 99), i + 1), 100);
    const rvolValue =
      this.volumeKind === "none"
        ? null
        : rvol(
            closed.slice(Math.max(0, i - 19), i + 1).map((c) => c.v),
            20,
          );
    const recentClosed = closed.slice(-100);
    const volumeZeroShare =
      recentClosed.length > 0
        ? recentClosed.filter((c) => c.v === 0).length / recentClosed.length
        : 0;
    const obvLast = values.obv[i] ?? null;
    const obvEma20 = emaOfSeries(values.obv.slice(Math.max(0, i - 249), i + 1), 20, null);
    const obvAboveEma20 = obvLast === null || obvEma20 === null ? null : obvLast > obvEma20;
    const mfi14 = lastValue(series.mfi, i, "value");
    const zones = this.zonesByBar[i] ?? { buy: [], sell: [] };
    const pivotLast = series.pivot[i];
    const pivot =
      pivotLast !== undefined
        ? (() => {
            const s1 = numOrNull(pivotLast.values["s1"]);
            const s2 = numOrNull(pivotLast.values["s2"]);
            const r1 = numOrNull(pivotLast.values["r1"]);
            const r2 = numOrNull(pivotLast.values["r2"]);
            return s1 !== null && s2 !== null && r1 !== null && r2 !== null
              ? { s1, s2, r1, r2 }
              : null;
          })()
        : null;
    const lastFive = closed.slice(-5);
    const swingHigh = lastFive.length > 0 ? Math.max(...lastFive.map((c) => c.h)) : null;
    const swingLow = lastFive.length > 0 ? Math.min(...lastFive.map((c) => c.l)) : null;

    // Regime 3 khung.
    const entryRegimeOut = regimeAt(series, values, this.entryBars, i, this.spread);
    const row = mtfRowFor(this.entryTfMinutes);
    const setupOut =
      row.setupTfMinutes === null ? null : this.htfRegimeAt(row.setupTfMinutes, closeTs);
    const trendOut =
      row.trendTfMinutes === null ? null : this.htfRegimeAt(row.trendTfMinutes, closeTs);

    // Warm-up: entry >= 200 nen dong + HTF trong ma tran du 600 nen.
    let warmupReady = i + 1 >= DECISION_ENTRY_WARMUP_CANDLES;
    if (warmupReady) {
      for (const tfMin of mtfRequiredTimeframes(this.entryTfMinutes)) {
        if (this.htfIndexAt(tfMin, closeTs) + 1 < DECISION_HTF_WARMUP_CANDLES) {
          warmupReady = false;
          break;
        }
      }
    }

    const closedCandles = closed
      .slice(-15)
      .map((c) => ({ ts: c.ts, o: c.o, h: c.h, l: c.l, c: c.c }));
    const scoreInput: DecisionScoreInput = {
      symbol: this.symbol,
      entryTfMinutes: this.entryTfMinutes,
      weights: this.weights,
      close: bar.c,
      low: bar.l,
      closedCandles,
      warmupReady,
      ema50,
      ema200,
      ema21,
      ema55,
      supertrendDirection,
      adx14,
      diPlus,
      diMinus,
      rsi14,
      ma9Rsi: ma9RsiValue,
      macdHist,
      macdHistPrev,
      stochK,
      stochD,
      atr14,
      atrPercentile,
      spread: this.spread,
      volumeKind: this.volumeKind,
      rvol: rvolValue,
      obvAboveEma20,
      mfi14,
      volumeZeroShare,
      zonesBuy: zones.buy,
      zonesSell: zones.sell,
      pivot,
      setupRegime: setupOut?.regime ?? null,
      trendRegime: trendOut?.regime ?? null,
    };

    return {
      scoreInput,
      entryRegime: entryRegimeOut.regime,
      setupRegime: setupOut?.regime ?? null,
      trendRegime: trendOut?.regime ?? null,
      regimeConfidence: entryRegimeOut.confidence,
      atr14,
      zonesBuy: zones.buy,
      zonesSell: zones.sell,
      pivot,
      swingHigh,
      swingLow,
      warmupReady,
    };
  }
}
