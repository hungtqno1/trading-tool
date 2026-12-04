import type { OrderBlockZone } from "@goldpulse/indicators";
import type { Regime } from "@goldpulse/regime";
import { analyzeMtf } from "@goldpulse/mtf";
import { mtfRowFor } from "@goldpulse/mtf";
import type { ScoreBreakdown } from "./types.js";
import type { ScoreWeights } from "./strategy-config.js";
import { SCORE_GROUPS } from "./types.js";

/**
 * ScoreCalculator — V11-4b §1 (v1.2 §5), ham thuan, deterministic.
 *
 * Cong thuc: Score_side = 100 x Σ(w_g x s_g,side) / Σ(w_g, g ∈ A).
 * Neu Σ(w_g, g ∈ A) < 70 -> INSUFFICIENT_DATA.
 * BUY va SELL tinh doc lap (hai breakdown rieng). SELL dung dieu
 * kien doi xung: dao dau so sanh, doi ho tro <-> khang cu.
 *
 * Ranh gioi (§1.5): ScoreCalculator NHAN gia tri chi bao da tinh
 * tu Indicator Engine — khong tu tinh EMA/RSI/MACD ben trong.
 * Cung input 2 lan -> output bit-identical (khong Date.now,
 * khong Math.random, khong doc Hub/store) — dieu kien bat buoc
 * cho TC-36 (realtime = backtest, lech <= 1e-9).
 *
 * Nhom co du lieu (A) — "nhom co du lieu" theo §1.2:
 * - trend: it nhat 1 trong 5 dieu kien T1–T5 danh gia duoc
 *   (du input); momentum: tuong tu M1–M4.
 * - structure: co ATR14 (can cho S1/S3) hoac co swing high/low
 *   (S2 breakout khong can ATR).
 * - volatility: co phan vi ATR14 (can cho X1).
 * - volume: §1.4 — volumeKind != "none" VA zeroVolumeShare < 0,2
 *   VA co RVOL (V1). Tick: chi V1 (trong so con 1,0); exchange:
 *   V1–V3 (0,5/0,25/0,25).
 * - mtf: entry TF != D1 (D1 loai nhom MTF khoi A; H4 chi F1,
 *   trong so con 1,0).
 * Dieu kien thieu input -> false (khong dat), khong bia so.
 */

export type VolumeKind = "exchange" | "tick" | "none";

export interface PivotLevels {
  s1: number;
  s2: number;
  r1: number;
  r2: number;
}

/** 1 nen toi gian dung cho S1–S3 (chi can OHLC + ts). */
export interface ScoreCandle {
  ts: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

export interface ScoreInput {
  symbol: string;
  /** Khung vao lenh, tinh bang phut (vd. M15 = 15, H1 = 60, D1 = 1440). */
  entryTfMinutes: number;
  weights: ScoreWeights;
  /** Gia dong hien tai (live luc chay 1 giay, gia dong luc commit). */
  close: number;
  /** Low nen hien tai (live luc chay, low nen vua dong luc commit) — dung cho S2 retest. */
  low: number;
  /** Nen da dong gan nhat cua khung vao lenh, cu -> moi (driver dua toi da 15 nen:
   * 5 cho swing, 10 cho muc pha + 5 nen truoc muc pha). */
  closedCandles: readonly ScoreCandle[];
  /** Chua du warm-up (§1.6: entry TF + setup/trend TF theo ma tran) -> INSUFFICIENT_DATA. */
  warmupReady: boolean;
  // --- Xu huong T1–T5 (null = chua co du lieu) ---
  ema50: number | null;
  ema200: number | null;
  ema21: number | null;
  ema55: number | null;
  /** Huong SuperTrend(10, 3); null khi chua tinh duoc. */
  supertrendDirection: "up" | "down" | null;
  adx14: number | null;
  diPlus: number | null;
  diMinus: number | null;
  // --- Dong luong M1–M4 ---
  rsi14: number | null;
  /** MA9 cua RSI (helper ma9Rsi V11-2); null khi chua du du lieu. */
  ma9Rsi: number | null;
  /** MACD histogram hien tai + nen truoc. */
  macdHist: number | null;
  macdHistPrev: number | null;
  stochK: number | null;
  stochD: number | null;
  // --- Bien dong X1 ---
  atr14: number | null;
  /** Phan vi ATR14 tren 100 nen (0-100, helper percentileRank V11-2); null khi chua du. */
  atrPercentile: number | null;
  /** Spread (cung don vi gia voi ATR); null khi khong co du lieu spread (D-23). */
  spread: number | null;
  // --- Volume V1–V3 ---
  volumeKind: VolumeKind;
  /** RVOL = volume / SMA20(volume) (helper rvol V11-2); null khi khong co volume. */
  rvol: number | null;
  /** OBV > EMA20(OBV); null khi khong tinh duoc. */
  obvAboveEma20: boolean | null;
  mfi14: number | null;
  /** Ti le nen volume=0 trong 100 nen dong gan nhat (dinh nghia panel V11-3, nguong 0,2). */
  volumeZeroShare: number;
  // --- Cau truc S1–S3 (D-57) ---
  /** Danh sach vung order-block (expose tu computeOrderBlockZones). */
  zonesBuy: readonly OrderBlockZone[];
  zonesSell: readonly OrderBlockZone[];
  /** Pivot daily classic (S1/S2/R1/R2); null khi chua co pivot. */
  pivot: PivotLevels | null;
  // --- MTF F1/F2 ---
  /** Regime khung thiet lap; null khi chua co. */
  setupRegime: Regime | null;
  /** Regime khung xu huong; null khi chua co. */
  trendRegime: Regime | null;
}

export interface ScoreOutput {
  buyScore: number;
  sellScore: number;
  breakdownBuy: ScoreBreakdown;
  breakdownSell: ScoreBreakdown;
  applicableGroups: (keyof ScoreBreakdown)[];
  /** true khi chua du warm-up hoac Σw(A) < 70. */
  insufficientData: boolean;
  /** "warmup" | "groups" | null. */
  insufficientReason: "warmup" | "groups" | null;
  /** Trang thai S1–S3 (Gate can cho quy tac RANGE + panel giai thich). */
  structureBuy: { s1: boolean; s2: boolean; s3: boolean };
  structureSell: { s1: boolean; s2: boolean; s3: boolean };
  /** He so spread cua X1 (D-23): 1 / 0,5 / 0. */
  spreadFactor: number;
}

/** Nguong Σw(A) toi thieu — duoi muc nay la INSUFFICIENT_DATA. */
export const MIN_APPLICABLE_WEIGHT = 70;
/** Nguong ADX cho T5 (>= 20 — khac regime la 25). */
export const T5_ADX_MIN = 20;
/** Nguong RVOL cho V1 (>= 1,2). */
export const V1_RVOL_MIN = 1.2;

function hasTrendInput(i: ScoreInput): boolean {
  return (
    (i.close !== undefined && i.ema50 !== null) ||
    (i.ema50 !== null && i.ema200 !== null) ||
    (i.ema21 !== null && i.ema55 !== null) ||
    i.supertrendDirection !== null ||
    (i.adx14 !== null && i.diPlus !== null && i.diMinus !== null)
  );
}

function hasMomentumInput(i: ScoreInput): boolean {
  return (
    i.rsi14 !== null ||
    (i.rsi14 !== null && i.ma9Rsi !== null) ||
    (i.macdHist !== null && i.macdHistPrev !== null) ||
    (i.stochK !== null && i.stochD !== null)
  );
}

function swingHigh(candles: readonly ScoreCandle[]): number | null {
  if (candles.length < 5) return null;
  let m = -Infinity;
  for (let k = candles.length - 5; k < candles.length; k++) {
    const c = candles[k];
    if (c !== undefined && c.h > m) m = c.h;
  }
  return Number.isFinite(m) ? m : null;
}

function swingLow(candles: readonly ScoreCandle[]): number | null {
  if (candles.length < 5) return null;
  let m = Infinity;
  for (let k = candles.length - 5; k < candles.length; k++) {
    const c = candles[k];
    if (c !== undefined && c.l < m) m = c.l;
  }
  return Number.isFinite(m) ? m : null;
}

/**
 * Muc pha gan nhat (D-58): swing high/low da bi pha trong 10 nen
 * dong gan nhat. Voi moi nen j (tu moi nhat tro ve, toi da 10 nen):
 * swing = max high / min low cua 5 nen truoc j; neu close_j vuot
 * swing thi swing do la muc pha. Chi xet muc pha gan nhat.
 */
export function nearestBrokenLevel(
  closedCandles: readonly ScoreCandle[],
  side: "BUY" | "SELL",
): number | null {
  const n = closedCandles.length;
  const start = Math.max(0, n - 10);
  for (let j = n - 1; j >= start; j--) {
    if (j < 5) continue;
    const before = closedCandles.slice(j - 5, j);
    if (before.length < 5) continue;
    if (side === "BUY") {
      let swing = -Infinity;
      for (const c of before) if (c.h > swing) swing = c.h;
      const breaker = closedCandles[j];
      if (breaker !== undefined && breaker.c > swing) return swing;
    } else {
      let swing = Infinity;
      for (const c of before) if (c.l < swing) swing = c.l;
      const breaker = closedCandles[j];
      if (breaker !== undefined && breaker.c < swing) return swing;
    }
  }
  return null;
}

interface SupportCandidate {
  top: number;
  bottom: number;
}
interface ResistanceCandidate {
  bottom: number;
  top: number;
}

function nearestSupport(
  close: number,
  zones: readonly OrderBlockZone[],
  pivotLevels: readonly number[],
  swing: number | null,
): SupportCandidate | null {
  let best: SupportCandidate | null = null;
  let bestDist = Infinity;
  const consider = (top: number, bottom: number): void => {
    const d = Math.abs(close - top);
    if (d < bestDist) {
      bestDist = d;
      best = { top, bottom };
    }
  };
  for (const z of zones) consider(z.top, z.bottom);
  for (const level of pivotLevels) consider(level, level);
  if (swing !== null) consider(swing, swing);
  return best;
}

function nearestResistanceByBottom(
  close: number,
  zones: readonly OrderBlockZone[],
  pivotLevels: readonly number[],
  swing: number | null,
): ResistanceCandidate | null {
  let best: ResistanceCandidate | null = null;
  let bestDist = Infinity;
  const consider = (bottom: number, top: number): void => {
    const d = Math.abs(close - bottom);
    if (d < bestDist) {
      bestDist = d;
      best = { bottom, top };
    }
  };
  for (const z of zones) consider(z.bottom, z.top);
  for (const level of pivotLevels) consider(level, level);
  if (swing !== null) consider(swing, swing);
  return best;
}

function nearestResistanceAbove(
  close: number,
  zones: readonly OrderBlockZone[],
  pivotLevels: readonly number[],
  swing: number | null,
): ResistanceCandidate | null {
  let best: ResistanceCandidate | null = null;
  let bestDist = Infinity;
  const consider = (bottom: number, top: number): void => {
    if (bottom <= close) return;
    const d = bottom - close;
    if (d < bestDist) {
      bestDist = d;
      best = { bottom, top };
    }
  };
  for (const z of zones) consider(z.bottom, z.top);
  for (const level of pivotLevels) consider(level, level);
  if (swing !== null) consider(swing, swing);
  return best;
}

function nearestSupportBelow(
  close: number,
  zones: readonly OrderBlockZone[],
  pivotLevels: readonly number[],
  swing: number | null,
): SupportCandidate | null {
  let best: SupportCandidate | null = null;
  let bestDist = Infinity;
  const consider = (top: number, bottom: number): void => {
    if (top >= close) return;
    const d = close - top;
    if (d < bestDist) {
      bestDist = d;
      best = { top, bottom };
    }
  };
  for (const z of zones) consider(z.top, z.bottom);
  for (const level of pivotLevels) consider(level, level);
  if (swing !== null) consider(swing, swing);
  return best;
}

/**
 * Muc khang cu gan nhat PHIA TREN gia (gia tri = day vung) — dung lam
 * TP1 cho lenh BUY (D-63). null khi khong co muc nao phia tren.
 */
export function nearestResistanceLevelAbove(
  close: number,
  zones: readonly OrderBlockZone[],
  pivotLevels: readonly number[],
  swing: number | null,
): number | null {
  const r = nearestResistanceAbove(close, zones, pivotLevels, swing);
  return r === null ? null : r.bottom;
}

/**
 * Muc ho tro gan nhat PHIA DUOI gia (gia tri = dinh vung) — dung lam
 * TP1 cho lenh SELL (D-63). null khi khong co muc nao phia duoi.
 */
export function nearestSupportLevelBelow(
  close: number,
  zones: readonly OrderBlockZone[],
  pivotLevels: readonly number[],
  swing: number | null,
): number | null {
  const s = nearestSupportBelow(close, zones, pivotLevels, swing);
  return s === null ? null : s.top;
}

/**
 * Day cua vung ho tro gan nhat (tinh theo |close - top|) — muc
 * invalidation cho SL cua lenh BUY (D-63: SL = invalidation - 0,5xATR).
 * null khi khong co ho tro nao.
 */
export function nearestSupportBottom(
  close: number,
  zones: readonly OrderBlockZone[],
  pivotLevels: readonly number[],
  swing: number | null,
): number | null {
  const s = nearestSupport(close, zones, pivotLevels, swing);
  return s === null ? null : s.bottom;
}

/**
 * Dinh cua vung khang cu gan nhat (tinh theo |close - bottom|) — muc
 * invalidation cho SL cua lenh SELL (D-63: SL = invalidation + 0,5xATR).
 * null khi khong co khang cu nao.
 */
export function nearestResistanceTop(
  close: number,
  zones: readonly OrderBlockZone[],
  pivotLevels: readonly number[],
  swing: number | null,
): number | null {
  const r = nearestResistanceByBottom(close, zones, pivotLevels, swing);
  return r === null ? null : r.top;
}

/** He so spread cua X1 (D-23): spread null -> 1; <= 0,10 -> 1; <= 0,15 -> 0,5; > 0,15 -> 0. */
export function spreadFactorOf(spread: number | null, atr14: number | null): number {
  if (spread === null || atr14 === null || atr14 <= 0) return 1;
  const ratio = spread / atr14;
  if (ratio <= 0.1) return 1;
  if (ratio <= 0.15) return 0.5;
  return 0;
}

/** Diem phan vi ATR cua X1: [20,80] -> 1; [10,20) hoac (80,90] -> 0,5; con lai -> 0. */
export function atrBandScore(percentile: number | null): number {
  if (percentile === null) return 0;
  if (percentile >= 20 && percentile <= 80) return 1;
  if ((percentile >= 10 && percentile < 20) || (percentile > 80 && percentile <= 90)) return 0.5;
  return 0;
}

export function calculateScores(input: ScoreInput): ScoreOutput {
  const { close, low, atr14 } = input;
  const row = mtfRowFor(input.entryTfMinutes);
  const sHigh = swingHigh(input.closedCandles);
  const sLow = swingLow(input.closedCandles);

  // --- Nhom co du lieu (A) ---
  const applicable: (keyof ScoreBreakdown)[] = [];
  if (hasTrendInput(input)) applicable.push("trend");
  if (hasMomentumInput(input)) applicable.push("momentum");
  if (atr14 !== null || sHigh !== null || sLow !== null) applicable.push("structure");
  if (input.atrPercentile !== null) applicable.push("volatility");
  const volumeAvailable =
    input.volumeKind !== "none" && input.volumeZeroShare < 0.2 && input.rvol !== null;
  if (volumeAvailable) applicable.push("volume");
  if (!row.noMtf) applicable.push("mtf");

  const weightSum = applicable.reduce((s, g) => s + input.weights[g], 0);
  const insufficientWarmup = !input.warmupReady;
  const insufficientGroups = weightSum < MIN_APPLICABLE_WEIGHT;
  const insufficientData = insufficientWarmup || insufficientGroups;
  const insufficientReason: ScoreOutput["insufficientReason"] = insufficientWarmup
    ? "warmup"
    : insufficientGroups
      ? "groups"
      : null;

  // --- Xu huong T1–T5 ---
  const t1Buy = input.ema50 !== null && close > input.ema50;
  const t1Sell = input.ema50 !== null && close < input.ema50;
  const t2Buy = input.ema50 !== null && input.ema200 !== null && input.ema50 > input.ema200;
  const t2Sell = input.ema50 !== null && input.ema200 !== null && input.ema50 < input.ema200;
  const t3Buy = input.ema21 !== null && input.ema55 !== null && input.ema21 > input.ema55;
  const t3Sell = input.ema21 !== null && input.ema55 !== null && input.ema21 < input.ema55;
  const t4Buy = input.supertrendDirection === "up";
  const t4Sell = input.supertrendDirection === "down";
  const t5Buy =
    input.diPlus !== null &&
    input.diMinus !== null &&
    input.adx14 !== null &&
    input.diPlus > input.diMinus &&
    input.adx14 >= T5_ADX_MIN;
  const t5Sell =
    input.diPlus !== null &&
    input.diMinus !== null &&
    input.adx14 !== null &&
    input.diMinus > input.diPlus &&
    input.adx14 >= T5_ADX_MIN;
  const trendBuy = 0.2 * [t1Buy, t2Buy, t3Buy, t4Buy, t5Buy].filter(Boolean).length;
  const trendSell = 0.2 * [t1Sell, t2Sell, t3Sell, t4Sell, t5Sell].filter(Boolean).length;

  // --- Dong luong M1–M4 ---
  const m1Buy = input.rsi14 !== null && input.rsi14 > 50;
  const m1Sell = input.rsi14 !== null && input.rsi14 < 50;
  const m2Buy = input.rsi14 !== null && input.ma9Rsi !== null && input.rsi14 > input.ma9Rsi;
  const m2Sell = input.rsi14 !== null && input.ma9Rsi !== null && input.rsi14 < input.ma9Rsi;
  const m3Buy =
    input.macdHist !== null &&
    input.macdHistPrev !== null &&
    input.macdHist > 0 &&
    input.macdHist > input.macdHistPrev;
  const m3Sell =
    input.macdHist !== null &&
    input.macdHistPrev !== null &&
    input.macdHist < 0 &&
    input.macdHist < input.macdHistPrev;
  const m4Buy =
    input.stochK !== null &&
    input.stochD !== null &&
    input.stochK > input.stochD &&
    input.stochK < 80;
  const m4Sell =
    input.stochK !== null &&
    input.stochD !== null &&
    input.stochK < input.stochD &&
    input.stochK > 20;
  const momentumBuy = 0.25 * [m1Buy, m2Buy, m3Buy, m4Buy].filter(Boolean).length;
  const momentumSell = 0.25 * [m1Sell, m2Sell, m3Sell, m4Sell].filter(Boolean).length;

  // --- Cau truc S1–S3 (D-57/D-58) ---
  const pivotS = input.pivot !== null ? [input.pivot.s1, input.pivot.s2] : [];
  const pivotR = input.pivot !== null ? [input.pivot.r1, input.pivot.r2] : [];
  const atr = atr14 !== null && atr14 > 0 ? atr14 : null;

  const supportBuy = nearestSupport(close, input.zonesBuy, pivotS, sLow);
  const s1Buy =
    atr !== null &&
    supportBuy !== null &&
    Math.abs(close - supportBuy.top) <= 0.5 * atr &&
    close > supportBuy.bottom;
  const resistanceBuy = nearestResistanceAbove(close, input.zonesSell, pivotR, sHigh);
  const s3Buy =
    atr !== null && (resistanceBuy === null ? true : resistanceBuy.bottom - close >= 1.5 * atr);
  const breakoutBuy = sHigh !== null && close > sHigh;
  const brokenBuy = nearestBrokenLevel(input.closedCandles, "BUY");
  const retestBuy =
    atr !== null &&
    brokenBuy !== null &&
    Math.abs(low - brokenBuy) <= 0.3 * atr &&
    close > brokenBuy;
  const s2Buy = breakoutBuy || retestBuy;

  const resistanceSell = nearestResistanceByBottom(close, input.zonesSell, pivotR, sHigh);
  const s1Sell =
    atr !== null &&
    resistanceSell !== null &&
    Math.abs(close - resistanceSell.bottom) <= 0.5 * atr &&
    close < resistanceSell.top;
  const supportSell = nearestSupportBelow(close, input.zonesBuy, pivotS, sLow);
  const s3Sell =
    atr !== null && (supportSell === null ? true : close - supportSell.top >= 1.5 * atr);
  const breakoutSell = sLow !== null && close < sLow;
  const brokenSell = nearestBrokenLevel(input.closedCandles, "SELL");
  const retestSell =
    atr !== null &&
    brokenSell !== null &&
    Math.abs(low - brokenSell) <= 0.3 * atr &&
    close < brokenSell;
  const s2Sell = breakoutSell || retestSell;

  const structureBuy = 0.4 * (s1Buy ? 1 : 0) + 0.3 * (s2Buy ? 1 : 0) + 0.3 * (s3Buy ? 1 : 0);
  const structureSell = 0.4 * (s1Sell ? 1 : 0) + 0.3 * (s2Sell ? 1 : 0) + 0.3 * (s3Sell ? 1 : 0);

  // --- Volume V1–V3 ---
  const v1 = input.rvol !== null && input.rvol >= V1_RVOL_MIN;
  const v2 = input.obvAboveEma20 === true;
  const v3Buy = input.mfi14 !== null && input.mfi14 > 50;
  const v3Sell = input.mfi14 !== null && input.mfi14 < 50;
  let volumeBuy = 0;
  let volumeSell = 0;
  if (input.volumeKind === "tick") {
    volumeBuy = v1 ? 1 : 0;
    volumeSell = v1 ? 1 : 0;
  } else if (input.volumeKind === "exchange") {
    volumeBuy = 0.5 * (v1 ? 1 : 0) + 0.25 * (v2 ? 1 : 0) + 0.25 * (v3Buy ? 1 : 0);
    volumeSell = 0.5 * (v1 ? 1 : 0) + 0.25 * (v2 ? 1 : 0) + 0.25 * (v3Sell ? 1 : 0);
  }

  // --- Bien dong X1 (chung BUY/SELL) ---
  const spreadFactor = spreadFactorOf(input.spread, atr14);
  const volatility = atrBandScore(input.atrPercentile) * spreadFactor;

  // --- MTF F1/F2 ---
  const mtfBuy = row.noMtf ? 0 : analyzeMtf(row, input.setupRegime, input.trendRegime, "BUY").score;
  const mtfSell = row.noMtf
    ? 0
    : analyzeMtf(row, input.setupRegime, input.trendRegime, "SELL").score;

  const groupScoreBuy: Record<keyof ScoreBreakdown, number> = {
    trend: trendBuy,
    momentum: momentumBuy,
    volume: volumeBuy,
    structure: structureBuy,
    volatility,
    mtf: mtfBuy,
  };
  const groupScoreSell: Record<keyof ScoreBreakdown, number> = {
    trend: trendSell,
    momentum: momentumSell,
    volume: volumeSell,
    structure: structureSell,
    volatility,
    mtf: mtfSell,
  };

  const breakdownBuy: ScoreBreakdown = {} as ScoreBreakdown;
  const breakdownSell: ScoreBreakdown = {} as ScoreBreakdown;
  for (const g of SCORE_GROUPS) {
    breakdownBuy[g] = Math.round(groupScoreBuy[g] * 1000) / 10;
    breakdownSell[g] = Math.round(groupScoreSell[g] * 1000) / 10;
  }

  const buyScore =
    weightSum > 0
      ? (applicable.reduce((s, g) => s + input.weights[g] * groupScoreBuy[g], 0) / weightSum) * 100
      : 0;
  const sellScore =
    weightSum > 0
      ? (applicable.reduce((s, g) => s + input.weights[g] * groupScoreSell[g], 0) / weightSum) * 100
      : 0;

  return {
    buyScore: Math.round(buyScore * 100) / 100,
    sellScore: Math.round(sellScore * 100) / 100,
    breakdownBuy,
    breakdownSell,
    applicableGroups: applicable,
    insufficientData,
    insufficientReason,
    structureBuy: { s1: s1Buy, s2: s2Buy, s3: s3Buy },
    structureSell: { s1: s1Sell, s2: s2Sell, s3: s3Sell },
    spreadFactor,
  };
}
