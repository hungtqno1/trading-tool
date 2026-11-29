import type { Candle } from "@goldpulse/core";
import { atrDef } from "../atr.js";
import { aiScoreDef } from "./ai-score.js";
import { aiTrendDef } from "./ai-trend.js";

/**
 * Harness backtest ngoai mau (out-of-sample) cho 2 chi bao AI —
 * docs/ai-model.md, ADR-0008.
 *
 * CHI DO, KHONG CHINH MO HINH: harness nay chi chay cac chi bao da co
 * tren du lieu that va ghi lai so lieu. Khong doi trong so, khong doi
 * luat gop, khong fit bat cu tham so nao tren tap held-out.
 *
 * Cach chay (xac dinh, tai tao duoc): doc toan bo nen M1 BTCUSDT that
 * (fixtures/btcusdt_m1_30d.csv, 43.666 nen), commit lan luot tung nen
 * DA DONG qua ca hai chi bao (chi dung nen da commit — KHONG nhin
 * truoc tuong lai), ghi lai du doan tai moi nen thuoc tap held-out.
 * Nhan that tinh SAU DO: huong gia dong sau H=5 nen, nguong di ngang
 * ±0,5 ATR(14) — dung dinh nghia nhan trong docs/ai-model.md muc 1.2.
 * 5 nen cuoi khong co nhan thi loai khoi mau danh gia.
 *
 * Ranh gioi held-out (kiem chung tu scripts/train_ai_trend.py, khong
 * doan): chia theo thoi gian 80/20, nen ranh gioi = int(0,80 * 43666)
 * = 34932 (0-based), nen 2026-11-23 06:12 UTC. Mau danh gia = chi so
 * 34932..43660 (8.729 mau); warmup 55 nen da qua tu lau truoc ranh
 * gioi nen moi mau held-out deu co du doan khac null.
 *
 * Moi dau ra cua backtest nay gan nhan "Khong phai khuyen nghi dau
 * tu": day la do tuong quan / do chinh xac tren du lieu lich su, KHONG
 * phai bang chung hieu qua giao dich that (chua tinh phi, truot gia,
 * khop lenh).
 */

/** Nen dau tap held-out (0-based) — int(0,80 * 43666). */
export const HELDOUT_START_INDEX = 34932;
/** Horizon du bao / nhan: gia dong sau H nen. */
export const HORIZON_H = 5;
/** Nguong di ngang: |loi suat| <= nguong (theo ATR) -> sideways. */
export const SIDEWAYS_THRESHOLD_ATR = 0.5;
/** Warmup toi thieu cua ca hai chi bao AI (55 nen, do EMA55). */
export const WARMUP_CANDLES = 55;

/** Lop: 0 = up (tang), 1 = sideways (di ngang), 2 = down (giam). */
export const CLASS_NAMES = ["up", "sideways", "down"] as const;
export type ClassIndex = 0 | 1 | 2;

/** Bien hieu chuan confidence: 0,3–0,4 ... 0,9–1,0 (7 bin, rong 0,1). */
export const CALIBRATION_BIN_EDGES = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0] as const;
/** Nhom score de do loi suat trung binh sau 5 nen. */
export const SCORE_BUCKETS = [
  { label: "<30", min: Number.NEGATIVE_INFINITY, max: 30 },
  { label: "30-45", min: 30, max: 45 },
  { label: "45-55", min: 45, max: 55 },
  { label: "55-70", min: 55, max: 70 },
  { label: ">70", min: 70, max: Number.POSITIVE_INFINITY },
] as const;

/** Nhan that tu loi suat chuan hoa theo ATR. */
export function classifyLabel(retAtr: number): ClassIndex {
  if (retAtr > SIDEWAYS_THRESHOLD_ATR) return 0;
  if (retAtr < -SIDEWAYS_THRESHOLD_ATR) return 2;
  return 1;
}

/** Argmax 3 xac suat; hoa thi uu tien lop truoc (up > sideways > down). */
export function argmaxClass(pUp: number, pSideways: number, pDown: number): ClassIndex {
  if (pUp >= pSideways && pUp >= pDown) return 0;
  if (pSideways >= pDown) return 1;
  return 2;
}

/** Mot mau danh gia tai 1 nen held-out (du doan + nhan that). */
export interface BacktestSample {
  /** Chi so 0-based trong file CSV. */
  index: number;
  /** Epoch ms cua nen. */
  ts: number;
  /** Xac suat ai-trend. */
  pUp: number;
  pSideways: number;
  pDown: number;
  /** Confidence ai-trend = max 3 xac suat. */
  trendConfidence: number;
  /** Lop argmax cua ai-trend. */
  predicted: ClassIndex;
  /** Nhan that (huong gia dong sau H nen, nguong ±0,5 ATR). */
  trueLabel: ClassIndex;
  /** Loi suat sau H nen, chuan hoa theo ATR(14) tai nen hien tai. */
  forwardReturnAtr: number;
  /** Diem ai-score (0–100). */
  score: number;
  /** Confidence ai-score = |S| (do dong thuan, KHONG phai xac suat). */
  scoreConfidence: number;
}

export interface PerClassMetrics {
  class: (typeof CLASS_NAMES)[number];
  precision: number;
  recall: number;
  f1: number;
  /** So mau that thuoc lop (hang confusion matrix). */
  support: number;
  /** So lan mo hinh doan lop nay (cot confusion matrix). */
  predictedCount: number;
}

export interface CalibrationBin {
  /** Bien duoi (bao gom). */
  low: number;
  /** Bien tren (khong bao gom, tru bin cuoi bao gom ca 1,0). */
  high: number;
  /** So du doan roi vao bin. */
  count: number;
  /** Confidence trung binh trong bin. */
  meanConfidence: number;
  /** Ty le argmax dung thuc te trong bin. */
  accuracy: number;
}

export interface AiTrendMetrics {
  samples: number;
  accuracy: number;
  /** Hang = nhan that, cot = du doan; thu tu up / sideways / down. */
  confusionMatrix: [[number, number, number], [number, number, number], [number, number, number]];
  perClass: [PerClassMetrics, PerClassMetrics, PerClassMetrics];
  /** So lan argmax la moi lop (up / sideways / down). */
  predictedCounts: [number, number, number];
  /** So mau that moi lop (up / sideways / down). */
  trueCounts: [number, number, number];
  /** Baseline: luon doan lop da so (down tren tap nay). */
  majorityClass: (typeof CLASS_NAMES)[number];
  majorityBaselineAccuracy: number;
  /** Baseline: luon doan sideways. */
  alwaysSidewaysAccuracy: number;
  calibration: CalibrationBin[];
}

export interface ScoreBucketMetrics {
  label: string;
  count: number;
  /** Loi suat trung binh sau 5 nen (don vi ATR). */
  meanForwardReturnAtr: number;
  /** Ty le mau co loi suat sau 5 nen > 0. */
  positiveShare: number;
}

export interface AiScoreMetrics {
  samples: number;
  /** Pearson giua (score-50) va loi suat 5 nen chuan hoa theo ATR. */
  pearsonScoreVsReturn: number;
  /** Spearman giua (score-50) va loi suat 5 nen chuan hoa theo ATR. */
  spearmanScoreVsReturn: number;
  /** Do chinh xac dau: sign(score-50) vs dau loi suat 5 nen. */
  signAccuracyAll: number;
  /** Nhu tren, loai nhom trung tinh score 45–55. */
  signAccuracyExcludingNeutral: number;
  /** So mau dung de tinh signAccuracyExcludingNeutral. */
  signAccuracyExcludingNeutralSamples: number;
  /** So mau co loi suat sau 5 nen bang 0 chinh xac (dau khong xac dinh). */
  zeroReturnSamples: number;
  buckets: ScoreBucketMetrics[];
  scoreMean: number;
  scoreMedian: number;
  scoreMin: number;
  scoreMax: number;
  /** % nen co score > 70. */
  pctScoreAbove70: number;
  /** % nen co score < 30. */
  pctScoreBelow30: number;
}

/** Kiem chung vi du tinh tay docs/ai-model.md muc 2.3 (nen cuoi du lieu). */
export interface LastCandleCheck {
  index: number;
  tsUtc: string;
  close: number;
  pUp: number;
  pSideways: number;
  pDown: number;
  trendConfidence: number;
  score: number;
  scoreConfidence: number;
}

export interface BacktestReport {
  meta: {
    symbol: string;
    timeframe: string;
    dataFile: string;
    candlesTotal: number;
    dataStartUtc: string;
    dataEndUtc: string;
    heldoutStartIndex0Based: number;
    heldoutStartUtc: string;
    /** Nen cuoi co nhan (chi so 43660 = 2026-11-29 07:40 UTC). */
    heldoutEndUtc: string;
    horizonH: number;
    sidewaysThresholdAtr: number;
    warmupCandles: number;
    samplesEvaluated: number;
    /** 5 nen cuoi khong co nhan (khong co gia dong sau H nen). */
    samplesExcludedLastCandlesNoLabel: number;
    disclaimer: string;
  };
  aiTrend: AiTrendMetrics;
  aiScore: AiScoreMetrics;
  lastCandleCheck: LastCandleCheck;
}

function isoUtc(tsMs: number): string {
  return new Date(tsMs).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * Lay 1 key tu output Record cua chi bao (thieu key -> null; xem ghi
 * chu tuong tu trong ai-trend.ts — strict noUncheckedIndexedAccess).
 */
function outVal(out: Record<string, number | null>, key: string): number | null {
  return out[key] ?? null;
}

function mean(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mid = Math.floor(n / 2);
  if (n % 2 === 1) return sorted[mid] as number;
  return ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

function pearson(xs: readonly number[], ys: readonly number[]): number {
  const n = xs.length;
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = (xs[i] as number) - mx;
    const dy = (ys[i] as number) - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return 0;
  return sxy / Math.sqrt(sxx * syy);
}

/** Hang trung binh (trung binh khi bang nhau) — dung cho Spearman. */
function ranks(values: readonly number[]): number[] {
  const order = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const out = new Array<number>(values.length);
  let j = 0;
  while (j < order.length) {
    let k = j;
    while (
      k + 1 < order.length &&
      (order[k + 1] as { v: number }).v === (order[j] as { v: number }).v
    ) {
      k++;
    }
    // Hang 1-based, trung binh tren doan bang nhau [j..k].
    const avgRank = (j + k) / 2 + 1;
    for (let m = j; m <= k; m++) {
      out[(order[m] as { i: number }).i] = avgRank;
    }
    j = k + 1;
  }
  return out;
}

function spearman(xs: readonly number[], ys: readonly number[]): number {
  return pearson(ranks(xs), ranks(ys));
}

function computeTrendMetrics(samples: readonly BacktestSample[]): AiTrendMetrics {
  const n = samples.length;
  const cm: [[number, number, number], [number, number, number], [number, number, number]] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  let correct = 0;
  for (const s of samples) {
    const row = cm[s.trueLabel] as [number, number, number];
    row[s.predicted] += 1;
    if (s.predicted === s.trueLabel) correct += 1;
  }
  const trueCounts: [number, number, number] = [0, 0, 0];
  const predictedCounts: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const ki = k as ClassIndex;
    trueCounts[ki] = (cm[ki] as [number, number, number]).reduce((a, b) => a + b, 0);
    predictedCounts[ki] =
      (cm[0] as [number, number, number])[ki] +
      (cm[1] as [number, number, number])[ki] +
      (cm[2] as [number, number, number])[ki];
  }
  const perClass = CLASS_NAMES.map((name, k) => {
    const ki = k as ClassIndex;
    const tp = (cm[ki] as [number, number, number])[ki];
    const precision = predictedCounts[ki] === 0 ? 0 : tp / predictedCounts[ki];
    const recall = trueCounts[ki] === 0 ? 0 : tp / trueCounts[ki];
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
    return {
      class: name,
      precision,
      recall,
      f1,
      support: trueCounts[ki],
      predictedCount: predictedCounts[ki],
    };
  }) as [PerClassMetrics, PerClassMetrics, PerClassMetrics];
  const majorityIdx = trueCounts.indexOf(Math.max(...trueCounts)) as ClassIndex;
  const calibration: CalibrationBin[] = [];
  for (let b = 0; b < CALIBRATION_BIN_EDGES.length - 1; b++) {
    const low = CALIBRATION_BIN_EDGES[b] as number;
    const high = CALIBRATION_BIN_EDGES[b + 1] as number;
    const isLast = b === CALIBRATION_BIN_EDGES.length - 2;
    const inBin = samples.filter(
      (s) =>
        s.trendConfidence >= low && (isLast ? s.trendConfidence <= high : s.trendConfidence < high),
    );
    calibration.push({
      low,
      high,
      count: inBin.length,
      meanConfidence: inBin.length === 0 ? 0 : mean(inBin.map((s) => s.trendConfidence)),
      accuracy:
        inBin.length === 0
          ? 0
          : inBin.filter((s) => s.predicted === s.trueLabel).length / inBin.length,
    });
  }
  return {
    samples: n,
    accuracy: n === 0 ? 0 : correct / n,
    confusionMatrix: cm,
    perClass,
    predictedCounts,
    trueCounts,
    majorityClass: CLASS_NAMES[majorityIdx] as (typeof CLASS_NAMES)[number],
    majorityBaselineAccuracy: n === 0 ? 0 : trueCounts[majorityIdx] / n,
    alwaysSidewaysAccuracy: n === 0 ? 0 : trueCounts[1] / n,
    calibration,
  };
}

function computeScoreMetrics(samples: readonly BacktestSample[]): AiScoreMetrics {
  const n = samples.length;
  const centered = samples.map((s) => s.score - 50);
  const rets = samples.map((s) => s.forwardReturnAtr);
  const scores = samples.map((s) => s.score);
  let correctAll = 0;
  let correctExcl = 0;
  let exclN = 0;
  let zeroRet = 0;
  for (const s of samples) {
    if (s.forwardReturnAtr === 0) zeroRet += 1;
    if ((s.score - 50) * s.forwardReturnAtr > 0) correctAll += 1;
    if (s.score < 45 || s.score > 55) {
      exclN += 1;
      if ((s.score - 50) * s.forwardReturnAtr > 0) correctExcl += 1;
    }
  }
  const buckets: ScoreBucketMetrics[] = SCORE_BUCKETS.map((b) => {
    const inBucket = samples.filter((s) => s.score >= b.min && s.score < b.max);
    return {
      label: b.label,
      count: inBucket.length,
      meanForwardReturnAtr:
        inBucket.length === 0 ? 0 : mean(inBucket.map((s) => s.forwardReturnAtr)),
      positiveShare:
        inBucket.length === 0
          ? 0
          : inBucket.filter((s) => s.forwardReturnAtr > 0).length / inBucket.length,
    };
  });
  return {
    samples: n,
    pearsonScoreVsReturn: pearson(centered, rets),
    spearmanScoreVsReturn: spearman(centered, rets),
    signAccuracyAll: n === 0 ? 0 : correctAll / n,
    signAccuracyExcludingNeutral: exclN === 0 ? 0 : correctExcl / exclN,
    signAccuracyExcludingNeutralSamples: exclN,
    zeroReturnSamples: zeroRet,
    buckets,
    scoreMean: n === 0 ? 0 : mean(scores),
    scoreMedian: n === 0 ? 0 : median(scores),
    scoreMin: n === 0 ? 0 : Math.min(...scores),
    scoreMax: n === 0 ? 0 : Math.max(...scores),
    pctScoreAbove70: n === 0 ? 0 : samples.filter((s) => s.score > 70).length / n,
    pctScoreBelow30: n === 0 ? 0 : samples.filter((s) => s.score < 30).length / n,
  };
}

/**
 * Chay backtest ngoai mau tren toan bo nen da cho. Doc het lich su tu
 * dau (de cac chi bao con du warmup) nhung CHI danh gia cac nen held-out
 * co nhan (chi so HELDOUT_START_INDEX .. n-H-1).
 */
export function runHeldOutBacktest(candles: readonly Candle[]): {
  samples: BacktestSample[];
  report: BacktestReport;
} {
  const n = candles.length;
  if (n <= HELDOUT_START_INDEX + HORIZON_H) {
    throw new Error(
      `Backtest AI: can it nhat ${HELDOUT_START_INDEX + HORIZON_H + 1} nen (nhan duoc ${n})`,
    );
  }
  const trend = aiTrendDef.create(aiTrendDef.defaults);
  const score = aiScoreDef.create(aiScoreDef.defaults);
  const atr = atrDef.create(atrDef.defaults);
  const samples: BacktestSample[] = [];
  let lastTrend: Record<string, number | null> = {
    up: null,
    sideways: null,
    down: null,
    confidence: null,
  };
  let lastScore: Record<string, number | null> = { score: null, confidence: null };

  for (let i = 0; i < n; i++) {
    const c = candles[i] as Candle;
    const tOut = trend.commit(c);
    const sOut = score.commit(c);
    const aOut = atr.commit(c);
    lastTrend = tOut;
    lastScore = sOut;
    // Chi ghi mau held-out co nhan: can close[i+H] va ATR[i].
    if (i < HELDOUT_START_INDEX || i >= n - HORIZON_H) continue;
    const atrNow = aOut.value ?? null;
    const future = candles[i + HORIZON_H] as Candle;
    const pUp = outVal(tOut, "up");
    const pSideways = outVal(tOut, "sideways");
    const pDown = outVal(tOut, "down");
    const trendConfidence = outVal(tOut, "confidence");
    const scoreVal = outVal(sOut, "score");
    const scoreConfidence = outVal(sOut, "confidence");
    if (
      pUp === null ||
      pSideways === null ||
      pDown === null ||
      trendConfidence === null ||
      scoreVal === null ||
      scoreConfidence === null ||
      atrNow === null ||
      atrNow === 0
    ) {
      throw new Error(
        `Backtest AI: du doan null bat ngo tai nen held-out ${i} ` +
          `(sau warmup ${WARMUP_CANDLES} nen, dang le phai co du doan)`,
      );
    }
    const retAtr = (future.c - c.c) / atrNow;
    samples.push({
      index: i,
      ts: c.ts,
      pUp,
      pSideways,
      pDown,
      trendConfidence,
      predicted: argmaxClass(pUp, pSideways, pDown),
      trueLabel: classifyLabel(retAtr),
      forwardReturnAtr: retAtr,
      score: scoreVal,
      scoreConfidence,
    });
  }

  const last = samples[samples.length - 1] as BacktestSample;
  const lastCandle = candles[n - 1] as Candle;
  const lastPUp = outVal(lastTrend, "up");
  const lastPSideways = outVal(lastTrend, "sideways");
  const lastPDown = outVal(lastTrend, "down");
  const lastTrendConf = outVal(lastTrend, "confidence");
  const lastScoreVal = outVal(lastScore, "score");
  const lastScoreConf = outVal(lastScore, "confidence");
  if (
    lastPUp === null ||
    lastPSideways === null ||
    lastPDown === null ||
    lastTrendConf === null ||
    lastScoreVal === null ||
    lastScoreConf === null
  ) {
    throw new Error("Backtest AI: du doan null bat ngo tai nen cuoi du lieu");
  }
  const report: BacktestReport = {
    meta: {
      symbol: "BTCUSDT",
      timeframe: "M1",
      dataFile: "fixtures/btcusdt_m1_30d.csv",
      candlesTotal: n,
      dataStartUtc: isoUtc((candles[0] as Candle).ts),
      dataEndUtc: isoUtc(lastCandle.ts),
      heldoutStartIndex0Based: HELDOUT_START_INDEX,
      heldoutStartUtc: isoUtc((candles[HELDOUT_START_INDEX] as Candle).ts),
      heldoutEndUtc: isoUtc(last.ts),
      horizonH: HORIZON_H,
      sidewaysThresholdAtr: SIDEWAYS_THRESHOLD_ATR,
      warmupCandles: WARMUP_CANDLES,
      samplesEvaluated: samples.length,
      samplesExcludedLastCandlesNoLabel: HORIZON_H,
      disclaimer:
        "Khong phai khuyen nghi dau tu. Backtest tren du lieu lich su BTCUSDT M1 " +
        "23-29/11/2026; khong phai bang chung hieu qua giao dich that (chua tinh " +
        "phi, truot gia, khop lenh).",
    },
    aiTrend: computeTrendMetrics(samples),
    aiScore: computeScoreMetrics(samples),
    lastCandleCheck: {
      index: n - 1,
      tsUtc: isoUtc(lastCandle.ts),
      close: lastCandle.c,
      pUp: lastPUp,
      pSideways: lastPSideways,
      pDown: lastPDown,
      trendConfidence: lastTrendConf,
      score: lastScoreVal,
      scoreConfidence: lastScoreConf,
    },
  };
  return { samples, report };
}
