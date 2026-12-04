import type { Candle } from "@goldpulse/core";
import { computeK1Metrics, type K1Metrics, type K1TradeInput } from "./metrics.js";

/**
 * Chia doan OOS / Walk-forward — V11-5 §5.
 *
 * Chi chia theo thoi gian, KHONG xao tron. Ranh gioi doan luon la
 * gio dong nen — khong cat giua nen. Warm-up (600 nen dau, HTF
 * V11-1b) chi de nap chi bao, khong tinh trade nao trong do.
 */

export type SegmentName = "train" | "validation" | "oos";

export interface DataSegment {
  name: SegmentName;
  /** Nen thuoc doan (da sap theo ts). */
  candles: Candle[];
  /** ts nen dau doan (gio mo). */
  fromTs: number;
  /** ts dong nen cuoi doan (gio dong) — [fromTs, toTs). */
  toTs: number;
  /** Do dai 1 nen (ms) — de doi gio mo sang gio dong. */
  candleMs: number;
}

export interface SplitRatios {
  train: number;
  validation: number;
  oos: number;
}

/** O-V11-5-2 DA CHOT: 60/20/20. */
export const DEFAULT_SPLIT_RATIOS: SplitRatios = { train: 0.6, validation: 0.2, oos: 0.2 };

/** Warm-up HTF (V11-1b): 600 nen dau chi de nap chi bao. */
export const HTF_WARMUP_CANDLES = 600;

/** So nen toi thieu trong phan du lieu kha dung (sau warm-up) de chia doan. */
export const MIN_USABLE_CANDLES = 30;

export const DAY_MS = 86_400_000;

export interface SplitResult {
  warmup: Candle[];
  train: DataSegment;
  validation: DataSegment;
  oos: DataSegment;
}

function sortedCandles(candles: readonly Candle[]): Candle[] {
  return [...candles].sort((a, b) => a.ts - b.ts);
}

/**
 * Uoc luong do dai 1 nen (ms) tu hieu ts cac nen dau (trung vi 10
 * hieu dau). Gia dinh nen cach deu (dung cho nen backtest).
 */
export function inferCandleMs(candles: readonly Candle[]): number {
  if (candles.length < 2) return 60_000;
  const diffs: number[] = [];
  for (let i = 1; i < Math.min(candles.length, 11); i++) {
    diffs.push(candles[i]!.ts - candles[i - 1]!.ts);
  }
  diffs.sort((a, b) => a - b);
  const median = diffs[Math.floor(diffs.length / 2)]!;
  return median > 0 ? median : 60_000;
}

function makeSegment(name: SegmentName, candles: Candle[], candleMs: number): DataSegment {
  const first = candles[0]!;
  const last = candles[candles.length - 1]!;
  return { name, candles, fromTs: first.ts, toTs: last.ts + candleMs, candleMs };
}

/**
 * Chia 3 doan train/validation/OOS tren phan du lieu kha dung
 * (bo warm-up dau). Dem nen: train = floor(N*r_train),
 * validation = floor(N*r_val), OOS nhan phan con lai (khong mat nen).
 */
export function splitSegments(
  candles: readonly Candle[],
  ratios: SplitRatios = DEFAULT_SPLIT_RATIOS,
  warmupCandles: number = HTF_WARMUP_CANDLES,
): SplitResult {
  for (const [name, r] of [
    ["train", ratios.train],
    ["validation", ratios.validation],
    ["oos", ratios.oos],
  ] as const) {
    if (!Number.isFinite(r) || r <= 0 || r >= 1) {
      throw new RangeError(`[splits] ti le ${name} phai trong (0, 1) (nhan duoc ${r})`);
    }
  }
  const sum = ratios.train + ratios.validation + ratios.oos;
  if (Math.abs(sum - 1) > 1e-9) {
    throw new RangeError(`[splits] tong ti le phai = 1 (nhan duoc ${sum})`);
  }
  if (!Number.isInteger(warmupCandles) || warmupCandles < 0) {
    throw new RangeError(`[splits] warm-up phai la so nguyen >= 0 (nhan duoc ${warmupCandles})`);
  }
  const sorted = sortedCandles(candles);
  if (sorted.length < warmupCandles + MIN_USABLE_CANDLES) {
    throw new RangeError(
      `[splits] không đủ dữ liệu: cần tối thiểu ${warmupCandles + MIN_USABLE_CANDLES} nến ` +
        `(warm-up ${warmupCandles} + ${MIN_USABLE_CANDLES} nến đoạn), chỉ có ${sorted.length}`,
    );
  }
  const candleMs = inferCandleMs(sorted);
  const warmup = sorted.slice(0, warmupCandles);
  const usable = sorted.slice(warmupCandles);
  const trainCount = Math.floor(usable.length * ratios.train);
  const valCount = Math.floor(usable.length * ratios.validation);
  const oosCount = usable.length - trainCount - valCount;
  for (const [name, count] of [
    ["train", trainCount],
    ["validation", valCount],
    ["oos", oosCount],
  ] as const) {
    if (count < 1) {
      throw new RangeError(`[splits] ti le cho doan ${name} qua nho: doan co 0 nen`);
    }
  }
  return {
    warmup,
    train: makeSegment("train", usable.slice(0, trainCount), candleMs),
    validation: makeSegment(
      "validation",
      usable.slice(trainCount, trainCount + valCount),
      candleMs,
    ),
    oos: makeSegment("oos", usable.slice(trainCount + valCount), candleMs),
  };
}

/** Walk-forward — V11-5 §5.2. Config CO DINH (khong toi uu tham so). */
export interface WalkForwardConfig {
  trainDays: number;
  testDays: number;
  stepDays: number;
  warmupCandles?: number;
}

/** O-V11-5-2 DA CHOT: train 60 ngay / test 15 ngay / truot 15 ngay. */
export const DEFAULT_WALK_FORWARD_CONFIG: WalkForwardConfig = {
  trainDays: 60,
  testDays: 15,
  stepDays: 15,
};

export interface WalkForwardFold {
  index: number;
  trainFromTs: number;
  trainToTs: number;
  testFromTs: number;
  testToTs: number;
  trainCandles: number;
  testCandles: number;
}

/** Chi so dau tien co ts >= target (nhi phan, mang da sap). */
function lowerBound(candles: readonly Candle[], target: number): number {
  let lo = 0;
  let hi = candles.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid]!.ts < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Sinh cac fold walk-forward (rolling, test khong overlapping).
 * - Fold i: train [anchor, anchor+trainDays), test [trainEnd, trainEnd+testDays),
 *   anchor truot stepDays moi fold. Voi stepDays == testDays, cac cua
 *   test noi nhau lien tuc, khong chong lap.
 * - Cua test co the ngan hon testDays o fold cuoi (het du lieu) — van
 *   tinh, ghi ro testCandles thuc te trong bao cao.
 * - Dung khi cua test khong con nen nao (khong sinh fold rong).
 * - Tra [] khi du lieu khong du ca warm-up (caller hien ghi chu
 *   "không đủ dữ liệu", khong throw).
 */
export function walkForwardFolds(
  candles: readonly Candle[],
  config: WalkForwardConfig = DEFAULT_WALK_FORWARD_CONFIG,
): WalkForwardFold[] {
  const { trainDays, testDays, stepDays } = config;
  const warmupCandles = config.warmupCandles ?? HTF_WARMUP_CANDLES;
  for (const [name, v] of [
    ["trainDays", trainDays],
    ["testDays", testDays],
    ["stepDays", stepDays],
  ] as const) {
    if (!Number.isInteger(v) || v <= 0) {
      throw new RangeError(`[splits] ${name} phai la so nguyen > 0 (nhan duoc ${v})`);
    }
  }
  if (stepDays < testDays) {
    throw new RangeError(
      `[splits] stepDays (${stepDays}) phai >= testDays (${testDays}) de cua test khong chong lap`,
    );
  }
  if (!Number.isInteger(warmupCandles) || warmupCandles < 0) {
    throw new RangeError(`[splits] warm-up phai la so nguyen >= 0 (nhan duoc ${warmupCandles})`);
  }
  const sorted = sortedCandles(candles);
  if (sorted.length <= warmupCandles) return [];
  const candleMs = inferCandleMs(sorted);
  const lastTs = sorted[sorted.length - 1]!.ts;
  const folds: WalkForwardFold[] = [];
  const startTs = sorted[warmupCandles]!.ts;
  for (let i = 0; i < 1000; i++) {
    const anchor = startTs + i * stepDays * DAY_MS;
    const trainEnd = anchor + trainDays * DAY_MS;
    const testEnd = trainEnd + testDays * DAY_MS;
    const trainStartIdx = lowerBound(sorted, anchor);
    const trainEndIdx = lowerBound(sorted, trainEnd);
    const testStartIdx = trainEndIdx;
    const testEndIdx = lowerBound(sorted, testEnd);
    // Het du lieu: cua test khong con nen nao -> dung.
    if (testStartIdx >= sorted.length) break;
    // Fold suy bien (cua train rong, vd. khoang trong du lieu) -> dung.
    if (trainEndIdx <= trainStartIdx) break;
    folds.push({
      index: i,
      trainFromTs: sorted[trainStartIdx]!.ts,
      trainToTs: trainEndIdx < sorted.length ? sorted[trainEndIdx]!.ts : lastTs + candleMs,
      testFromTs: sorted[testStartIdx]!.ts,
      testToTs: testEndIdx < sorted.length ? sorted[testEndIdx]!.ts : lastTs + candleMs,
      trainCandles: trainEndIdx - trainStartIdx,
      testCandles: testEndIdx - testStartIdx,
    });
  }
  return folds;
}

/** Ngay UTC "YYYY-MM-DD" — dinh dang on dinh, khong phu thuoc mui gio may. */
export function toISODate(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

export interface WalkForwardFoldResult {
  fold: WalkForwardFold;
  metrics: K1Metrics;
}

/** Fold co >= 5 lenh moi du de ket luan (§5.2). */
export const MIN_FOLD_TRADES = 5;

export interface WalkForwardAggregate {
  mean: number;
  median: number;
  worst: number;
  stddev: number;
  n: number;
}

export interface WalkForwardSummaryRow {
  index: number;
  /** "YYYY-MM-DD – YYYY-MM-DD" cua cua test. */
  periodLabel: string;
  totalTrades: number;
  netReturn: number | null;
  profitFactor: number;
  maxDrawdown: number;
  enoughTrades: boolean;
  note: string | null;
}

export interface WalkForwardSummary {
  totalFolds: number;
  enoughFolds: number;
  profitableFolds: number;
  folds: WalkForwardSummaryRow[];
  aggregate: {
    netReturn: WalkForwardAggregate | null;
    winRate: WalkForwardAggregate;
    profitFactor: WalkForwardAggregate;
    maxDrawdown: WalkForwardAggregate;
  } | null;
  /** Chi so lieu, khong ket luan "chien luoc tot" (§5.2). */
  stabilityNote: string;
}

function summarizeNumbers(values: number[], worstKind: "min" | "max"): WalkForwardAggregate {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = sorted.reduce((s, v) => s + v, 0) / n;
  const median = n % 2 === 1 ? sorted[(n - 1) / 2]! : (sorted[n / 2 - 1]! + sorted[n / 2]!) / 2;
  const worst = worstKind === "min" ? sorted[0]! : sorted[n - 1]!;
  const variance = sorted.reduce((s, v) => s + (v - mean) * (v - mean), 0) / n;
  return { mean, median, worst, stddev: Math.sqrt(variance), n };
}

/**
 * Tong hop bao cao walk-forward (§5.2): bang moi fold + tong hop
 * (trung binh, trung vi, TE NHAT, do lech chuan). Fold < 5 lenh
 * khong tinh vao trung binh, ghi "không đủ lệnh để kết luận".
 */
export function summarizeWalkForward(
  results: readonly WalkForwardFoldResult[],
): WalkForwardSummary {
  const folds: WalkForwardSummaryRow[] = results.map(({ fold, metrics }) => {
    const enough = metrics.totalTrades >= MIN_FOLD_TRADES;
    return {
      index: fold.index,
      periodLabel: `${toISODate(fold.testFromTs)} – ${toISODate(fold.testToTs)}`,
      totalTrades: metrics.totalTrades,
      netReturn: metrics.netReturn,
      profitFactor: metrics.profitFactor,
      maxDrawdown: metrics.maxDrawdown,
      enoughTrades: enough,
      note: enough ? null : "không đủ lệnh để kết luận",
    };
  });
  const enough = results.filter(({ metrics }) => metrics.totalTrades >= MIN_FOLD_TRADES);
  const profitableFolds = enough.filter(({ metrics }) => metrics.totalPnl > 0).length;
  let aggregate: WalkForwardSummary["aggregate"] = null;
  if (enough.length > 0) {
    const netReturns = enough
      .map(({ metrics }) => metrics.netReturn)
      .filter((v): v is number => v !== null);
    aggregate = {
      netReturn: netReturns.length > 0 ? summarizeNumbers(netReturns, "min") : null,
      winRate: summarizeNumbers(
        enough.map(({ metrics }) => metrics.winRate),
        "min",
      ),
      profitFactor: summarizeNumbers(
        enough.map(({ metrics }) => metrics.profitFactor),
        "min",
      ),
      maxDrawdown: summarizeNumbers(
        enough.map(({ metrics }) => metrics.maxDrawdown),
        "max",
      ),
    };
  }
  const stabilityNote =
    enough.length === 0
      ? "Chưa đủ dữ liệu để nhận xét độ ổn định (không fold nào đủ lệnh)."
      : `${profitableFolds}/${enough.length} fold có lãi` +
        (results.length > enough.length
          ? `; ${results.length - enough.length} fold không đủ lệnh để kết luận`
          : "");
  return {
    totalFolds: results.length,
    enoughFolds: enough.length,
    profitableFolds,
    folds,
    aggregate,
    stabilityNote,
  };
}

export interface ThreeSegmentReport {
  train: K1Metrics;
  validation: K1Metrics;
  oos: K1Metrics;
  /** So lenh thoat truoc doan train (trong warm-up) hoac sau doan OOS. */
  excludedTrades: number;
  oosVsInSample: {
    /** Chenh lech ty le thang OOS - train (diem phan tram). */
    winRateDiffPp: number;
    /** Chenh lech lai rong OOS - train (diem phan tram); null khi thieu PnL tien. */
    netReturnDiffPp: number | null;
  };
}

/**
 * Bao cao 3 doan (§4.2): moi doan tinh K1 rieng. Lenh gan vao doan
 * theo exitTs — thuoc doan nao neu exitTs la gio dong cua 1 nen
 * trong doan do ([fromTs + candleMs, toTs], bao gom 2 dau): lenh
 * dong o dong nen cuoi cua train van tinh vao train, khong roi
 * sang validation. KHONG co nguong auto-pass/fail o V11-5.
 */
export function buildThreeSegmentReport(
  trades: readonly K1TradeInput[],
  split: SplitResult,
  opts: { equity0?: number } = {},
): ThreeSegmentReport {
  const ordered = [...trades].sort((a, b) => a.exitTs - b.exitTs);
  const buckets: Record<SegmentName, K1TradeInput[]> = {
    train: [],
    validation: [],
    oos: [],
  };
  let excludedTrades = 0;
  const inSegment = (t: K1TradeInput, seg: DataSegment): boolean =>
    t.exitTs >= seg.fromTs + seg.candleMs && t.exitTs <= seg.toTs;
  for (const t of ordered) {
    if (inSegment(t, split.train)) buckets.train.push(t);
    else if (inSegment(t, split.validation)) buckets.validation.push(t);
    else if (inSegment(t, split.oos)) buckets.oos.push(t);
    else excludedTrades += 1;
  }
  const train = computeK1Metrics(buckets.train, opts);
  const validation = computeK1Metrics(buckets.validation, opts);
  const oos = computeK1Metrics(buckets.oos, opts);
  return {
    train,
    validation,
    oos,
    excludedTrades,
    oosVsInSample: {
      winRateDiffPp: (oos.winRate - train.winRate) * 100,
      netReturnDiffPp:
        oos.netReturn !== null && train.netReturn !== null
          ? (oos.netReturn - train.netReturn) * 100
          : null,
    },
  };
}
