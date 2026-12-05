/**
 * TC-36 parity harness — V11-5 §7 (buoc 8, CONG CHAN GD5, Critical).
 *
 * So khop 2 duong chay quyet dinh tren CUNG fixture + CUNG config v1.2.0:
 * - Replay: DecisionService that (V11-4b) qua 4 tick mo phong / nen
 *   (gia O/H/L/C) + 1 lan danh gia dong nen — dung duong realtime.
 * - Backtest: DecisionBacktestRunner (PR3) — 1 lan danh gia / nen dong.
 * decision_events o MOI nen dong phai khop theo quy tac nghiem thu
 * §7.1 (SUA 05/12 theo quyet dinh cua Founder — chon (a): sua §7.1,
 * chap nhan 4 lech da dinh luong; han 6/12 giu nguyen): mot nen duoc
 * tinh la KHOP khi thoa (A) KHOP HOAN TOAN (cung decision, |score diff|
 * <= 1e-9) HOAC (B) LECH §3.5 DA BIET — ca 3 dong thoi: (1) diem khop
 * trong 1e-9 (lech chi o nhan quyet dinh, khong lech diem), (2) diem
 * dong max(buyScore, sellScore) thuoc [70, 75), (3) replay thuoc
 * {NO_TRADE, CANCEL} VA backtest thuoc {WAIT, CLOSE} (ca 2 deu khong
 * giao dich). Nen thoa (B) vao `knownDeviations` (dem + liet ke,
 * khong fail); verdict PASS khi `mismatches` rong. Bat ky nen nao
 * khong thoa (A) lan (B) → FAIL, Critical. CAM TUYET DOI: KHONG noi
 * long 1e-9, KHONG bo nen lech, KHONG skip/filter nen nao (ke ca nen
 * thoa (B)), KHONG mo rong tap quyet dinh (B)-3, KHONG dung (B) cho
 * lech diem ((B)-1 that bai → FAIL ngay).
 *
 * 5 tien dieu kien (§7.2, R7 checklist) — ca 2 phia deu thoa theo thiet ke:
 * (1) cung ScoreCalculator (C1) — scoreFn inject chung;
 * (2) cung indicator state/warm-up 600 — cung DecisionIndicatorBuilder,
 *     cung cach nap nen (giong executeDecisionBacktest);
 * (3) cung HTF can theo gio dong that — CandleAggregator epoch-aligned,
 *     giong runner;
 * (4) cung dinh nghia "nen dong" epoch ms UTC — closeTs = bar.ts + tfMs;
 * (5) chi so nen dong — compareParity chi so record tai moc dong nen.
 *
 * XAP XI CO CHU Y O PHA TICK (ghi ro de R7 kiem): builder chi tinh chi
 * bao tren nen DONG, nen tick trong nen i dung snapshot chi bao tai nen
 * dong i-1 (snapshotAt(i-1)), chi gia la live — close = gia tick, low =
 * low chay toi tick do. Tinh lai toan bo series cho moi tick la O(n^2)
 * va khong co trong thiet ke §7. Anh huong DUY NHAT cua pha tick len
 * ket qua so khop la heldSide (hysteresis) tai luc dong nen: candidate
 * hinh thanh trong nen (neu gate vuot nguong vao 75/15 o bat ky tick
 * nao va ton tai toi luc dong) lam cua dong dung nguong giu 70/10 thay
 * vi nguong vao 75/15. Record PRE/CANCEL trong nen KHONG duoc so (tien
 * dieu kien 5) — chi decision + score tai moc dong nen. Test TC-36 do
 * thuc nghiem xem xap xi nay co lam lech quyet dinh tai nen dong khong.
 *
 * KHONG look-ahead: tick trong nen i chi dung snapshotAt(i-1) + gia
 * O/H/L/C cua chinh nen i (gia da biet trong nen i o realtime); danh
 * gia dong nen dung snapshotAt(i) giong runner. Vi pham = Critical.
 */
import { CandleAggregator, DEFAULT_COST_MODEL } from "@goldpulse/core";
import type { Candle, ContractSpec, CostModel, DecisionEventRecord } from "@goldpulse/core";
import { mtfRequiredTimeframes } from "@goldpulse/mtf";
import { DecisionIndicatorBuilder } from "./decision-indicators.js";
import { volumeKindOf } from "./decision-runner.js";
import {
  decisionWeightsOf,
  type DecisionConfig,
  type DecisionEvalInput,
  type DecisionEvalOutput,
  type ScoreFn,
} from "./scoring.js";

/** Dung sai so khop diem (§7.1) — KHONG noi long. */
export const PARITY_SCORE_TOLERANCE = 1e-9;

/**
 * Vi tri 4 tick mo phong trong 1 nen (phan tram cua do dai nen) + gia
 * tuong ung [O, H, L, C]. Tick cuoi o 96% nam trong cua PRE [10s, 60s]
 * voi M5 (12s) / M15 (36s) — PRE co the phat trong replay, giong
 * realtime; voi M1, 3 tick dau nam trong cua (54s/36s/18s).
 */
export const REPLAY_TICK_FRACTIONS = [0.1, 0.4, 0.7, 0.96] as const;
export const REPLAY_TICK_PRICES = ["o", "h", "l", "c"] as const;

/** Input danh gia 1 tick trong nen — giong DecisionEvalInput + moc tick. */
export interface ReplayTickInput extends DecisionEvalInput {
  /** Dong ho gia tai tick (ms) — khong phai moc dong nen. */
  nowMs: number;
  /** ms con lai toi khi nen dong (>= 0). */
  timeToCloseMs: number;
}

/**
 * Evaluator phia replay: goi DecisionService that qua 2 duong tick/close
 * (inject qua interface — khong import implementation V11-4b truc tiep).
 * apps/desktop cung cap RealReplayEvaluator (adapter).
 */
export interface ReplayEvaluator {
  /** 1 tick trong nen (isCandleClose=false). */
  evaluateTick(input: ReplayTickInput): DecisionEvalOutput;
  /** Dong nen (isCandleClose=true) — giong DecisionEvaluator cua runner. */
  evaluateClose(input: DecisionEvalInput): DecisionEvalOutput;
}

export interface ReplayDriverConfig {
  symbol: string;
  /** Khung vao lenh, tinh bang phut (vd. M5 = 5). */
  entryTimeframe: number;
  /** Khoang chay [from, to) — epoch ms. */
  from: number;
  to: number;
  /** Nen M1 lich su, nguon su that duy nhat (nen da dong, sap theo ts). */
  candlesM1: readonly Candle[];
  /** Config chien luoc v1.2.0 (C4) — CUNG object voi phia backtest. */
  config: DecisionConfig;
  /** Ham cham diem (C1) — CUNG ham voi phia backtest. */
  scoreFn: ScoreFn;
  /** Service that (DecisionService) qua interface ReplayEvaluator. */
  evaluator: ReplayEvaluator;
  /** Cost model (D-3); mac dinh spread null / slippage 0 / fee 0. */
  costModel?: CostModel;
  /** Spec hop dong da kiem tra dung duoc; null = SPEC_MISSING. */
  spec?: ContractSpec | null;
  /** Von + % rui ro moi lenh; mac dinh equity 10_000, riskPct 0,005 (D-2 paper). */
  account?: { equity: number; riskPct: number };
}

export interface ReplayDriverResult {
  /** Toan bo records decision_events phia replay (tick + dong nen). */
  decisionEvents: DecisionEventRecord[];
  /** Record tai moc dong nen (1 record / nen — de so voi backtest). */
  closeRecords: DecisionEventRecord[];
  /** Moc dong nen (epoch ms) cua moi nen entry da dong — thu tu tang dan. */
  closeTimestamps: readonly number[];
  preCount: number;
  confirmedCount: number;
  cancelledCount: number;
}

function buildCloseEvalInput(
  config: ReplayDriverConfig,
  bar: Candle,
  closeTs: number,
  snap: ReturnType<DecisionIndicatorBuilder["snapshotAt"]>,
  scores: ReturnType<ScoreFn>,
  costModel: CostModel,
  spec: ContractSpec | null,
  account: { equity: number; riskPct: number },
): DecisionEvalInput {
  return {
    symbol: config.symbol,
    timeframeMinutes: config.entryTimeframe,
    candleCloseTs: closeTs,
    price: bar.c,
    closeGapFilled: bar.gapFilled === true,
    scores,
    entryRegime: snap.entryRegime,
    setupRegime: snap.setupRegime,
    trendRegime: snap.trendRegime,
    regimeConfidence: snap.regimeConfidence,
    zonesBuy: snap.zonesBuy,
    zonesSell: snap.zonesSell,
    pivot: snap.pivot,
    swingHigh: snap.swingHigh,
    swingLow: snap.swingLow,
    atr14: snap.atr14,
    spread: costModel.spread,
    spec,
    equity: account.equity,
    riskPct: account.riskPct,
    config: config.config,
  };
}

/**
 * Replay 1 ngay x N qua DecisionService that: moi nen entry da dong,
 * 4 tick mo phong (O/H/L/C) roi danh gia dong nen. Chuan bi nen giong
 * het executeDecisionBacktest (loc M1, gop entry + HTF, builder.prepare)
 * de tien dieu kien 2–4 thoa theo cau truc.
 */
export function executeReplay(config: ReplayDriverConfig): ReplayDriverResult {
  const { symbol, entryTimeframe } = config;
  if (!Number.isInteger(entryTimeframe) || entryTimeframe < 1) {
    throw new Error(
      `[parity] Khung vao lenh phai la so nguyen >= 1 phut (nhan duoc ${entryTimeframe})`,
    );
  }
  if (!Number.isFinite(config.from) || !Number.isFinite(config.to) || config.from >= config.to) {
    throw new RangeError("[parity] Khoang chay [from, to) khong hop le");
  }
  const costModel = config.costModel ?? DEFAULT_COST_MODEL;
  const spec = config.spec ?? null;
  const account = config.account ?? { equity: 10_000, riskPct: 0.005 };
  if (!Number.isFinite(account.equity) || account.equity <= 0) {
    throw new RangeError("[parity] equity phai la so huu han > 0");
  }
  if (!Number.isFinite(account.riskPct) || account.riskPct <= 0 || account.riskPct >= 1) {
    throw new RangeError("[parity] riskPct phai trong (0, 1)");
  }
  const tfMs = entryTimeframe * 60_000;

  // Giong executeDecisionBacktest: loc M1 trong [from, to), sap theo ts.
  const m1 = [...config.candlesM1]
    .filter(
      (c) =>
        c.ts >= config.from && c.ts < config.to && !(c.missing === true && c.gapFilled !== true),
    )
    .sort((a, b) => a.ts - b.ts);
  if (m1.length === 0) {
    throw new RangeError("[parity] Khong co nen M1 trong khoang chay");
  }
  const lastM1CloseTs = m1[m1.length - 1]!.ts + 60_000;

  // Gop M1 -> khung vao lenh + cac khung HTF trong ma tran (can epoch —
  // giong Hub). Chi giu nen da dong that (moc dong <= moc dong M1 cuoi).
  const entryBars = CandleAggregator.aggregate(m1, entryTimeframe).filter(
    (b) => b.ts + tfMs <= lastM1CloseTs,
  );
  if (entryBars.length === 0) {
    throw new RangeError("[parity] Khong co nen entry da dong trong khoang chay");
  }
  const htfBars: Record<number, readonly Candle[]> = {};
  for (const tfMin of mtfRequiredTimeframes(entryTimeframe)) {
    htfBars[tfMin] = CandleAggregator.aggregate(m1, tfMin).filter(
      (b) => b.ts + tfMin * 60_000 <= lastM1CloseTs,
    );
  }

  const builder = new DecisionIndicatorBuilder({
    symbol,
    entryTfMinutes: entryTimeframe,
    weights: decisionWeightsOf(config.config),
    volumeKind: volumeKindOf(m1),
    spread: costModel.spread,
  });
  builder.prepare(entryBars, htfBars);

  const decisionEvents: DecisionEventRecord[] = [];
  const closeRecords: DecisionEventRecord[] = [];
  const closeTimestamps: number[] = [];
  let preCount = 0;
  let confirmedCount = 0;
  let cancelledCount = 0;

  for (let i = 0; i < entryBars.length; i++) {
    const bar = entryBars[i] as Candle;
    const closeTs = bar.ts + tfMs;
    closeTimestamps.push(closeTs);

    // Pha tick: 4 tick mo phong O/H/L/C trong nen i. Chi bao lay tu
    // snapshotAt(i-1) (nen dong truoc — khong look-ahead); chi gia live.
    // Nen dau tien (i = 0) khong co snapshot truoc -> bo qua pha tick
    // (warm-up chua du nen khong the co candidate — giong realtime luc
    // moi khoi dong, khong anh huong so khop).
    if (i > 0) {
      const prevSnap = builder.snapshotAt(i - 1);
      let runningLow = Number.POSITIVE_INFINITY;
      for (let k = 0; k < REPLAY_TICK_FRACTIONS.length; k++) {
        const frac = REPLAY_TICK_FRACTIONS[k] as number;
        const priceKey = REPLAY_TICK_PRICES[k] as "o" | "h" | "l" | "c";
        const tickPrice = bar[priceKey];
        if (!Number.isFinite(tickPrice)) continue;
        runningLow = Math.min(runningLow, tickPrice);
        const nowMs = bar.ts + frac * tfMs;
        const tickScores = config.scoreFn({
          ...prevSnap.scoreInput,
          close: tickPrice,
          low: runningLow,
        });
        const tickOut = config.evaluator.evaluateTick({
          ...buildCloseEvalInput(
            config,
            bar,
            closeTs,
            prevSnap,
            tickScores,
            costModel,
            spec,
            account,
          ),
          // Gia tick thay cho gia dong nen o input dong nen.
          price: tickPrice,
          nowMs,
          timeToCloseMs: closeTs - nowMs,
        });
        decisionEvents.push(...tickOut.records);
        for (const ev of tickOut.emitted) {
          if (ev.kind === "PRE") preCount += 1;
          else if (ev.kind === "CONFIRM") confirmedCount += 1;
          else if (ev.kind === "CANCEL") cancelledCount += 1;
        }
      }
    }

    // Dong nen: danh gia giong het runner (snapshotAt(i) + gia dong).
    const snap = builder.snapshotAt(i);
    const scores = config.scoreFn(snap.scoreInput);
    const out = config.evaluator.evaluateClose(
      buildCloseEvalInput(config, bar, closeTs, snap, scores, costModel, spec, account),
    );
    decisionEvents.push(...out.records);
    closeRecords.push(...out.records);
    for (const ev of out.emitted) {
      if (ev.kind === "PRE") preCount += 1;
      else if (ev.kind === "CONFIRM") confirmedCount += 1;
      else if (ev.kind === "CANCEL") cancelledCount += 1;
    }
  }

  return {
    decisionEvents,
    closeRecords,
    closeTimestamps,
    preCount,
    confirmedCount,
    cancelledCount,
  };
}

/** 1 nen dong lech nhau giua 2 phia — hoac lech §3.5 da biet (khong fail). */
export interface ParityMismatch {
  closeTs: number;
  /** "missing-replay" | "missing-backtest" | "decision" | "score" | "known-deviation". */
  kind: "missing-replay" | "missing-backtest" | "decision" | "score" | "known-deviation";
  replayDecision: string | null;
  backtestDecision: string | null;
  replayKind: string | null;
  backtestKind: string | null;
  buyScoreDiff: number | null;
  sellScoreDiff: number | null;
}

export interface ParityStats {
  /** So nen dong co record o ca 2 phia. */
  compared: number;
  /** So record co quyet dinh that (khac INSUFFICIENT_DATA) moi phia. */
  nonInsufficientReplay: number;
  nonInsufficientBacktest: number;
  /** So record CONFIRM moi phia. */
  confirmedReplay: number;
  confirmedBacktest: number;
  /** So nen dong kind khac nhau (CANCEL vs CLOSE) — chi thong tin, khong fail. */
  kindDiffCount: number;
  maxBuyScoreDiff: number;
  maxSellScoreDiff: number;
}

export interface ParityComparison {
  /** true khi khong co mismatch NAO + co it nhat 1 nen dong duoc so. */
  pass: boolean;
  /** "PASS" khi mismatches rong (ke ca khi knownDeviations khong rong). */
  verdict: "PASS" | "FAIL";
  mismatches: ParityMismatch[];
  /**
   * Nen thoa (B) — lech §3.5 da biet (§7.1): dem + liet ke day du
   * (ts, quyet dinh 2 phia, diem), KHONG fail, KHONG gop vao mismatches.
   */
  knownDeviations: ParityMismatch[];
  stats: ParityStats;
}

function scoreOf(e: DecisionEventRecord): { buy: number | null; sell: number | null } {
  return {
    buy: typeof e.buyScore === "number" ? e.buyScore : null,
    sell: typeof e.sellScore === "number" ? e.sellScore : null,
  };
}

/** Loai record: reasons[0] = PRE / CONFIRM / CANCEL / CLOSE (schema C2). */
function recordKind(e: DecisionEventRecord): string {
  return e.reasons[0] ?? "";
}

function scoreDiff(a: number | null, b: number | null): number | null {
  if (a === null || b === null) return a === b ? 0 : null;
  return Math.abs(a - b);
}

/**
 * So khop record tai moc dong nen giua replay va backtest theo quy tac
 * nghiem thu §7.1 (SUA 05/12): nen KHOP khi thoa (A) khop hoan toan
 * (cung decision + |score diff| <= 1e-9) HOAC (B) lech §3.5 da biet
 * (diem khop trong 1e-9 + diem dong max(buy,sell) thuoc [70,75) +
 * replay thuoc {NO_TRADE, CANCEL} va backtest thuoc {WAIT, CLOSE}).
 * Nen thoa (B) vao `knownDeviations`, khong fail. Kind khac nhau
 * (CANCEL vs CLOSE — do pha tick) chi dem thong ke, khong fail, vi
 * backtest khong mo phong PRE trong nen (gioi han §3.5).
 */
export function compareParity(
  replayCloseRecords: readonly DecisionEventRecord[],
  backtestCloseRecords: readonly DecisionEventRecord[],
): ParityComparison {
  const replayByTs = new Map<number, DecisionEventRecord>();
  for (const r of replayCloseRecords) {
    // Moi moc dong nen chi co 1 record dong nen; record dau tien thang
    // (record sau cung ts chi xay ra khi evaluator tra thua — ghi nhan
    // o mismatch score/decision chu khong lang lang ghi de).
    if (!replayByTs.has(r.ts)) replayByTs.set(r.ts, r);
  }
  const backtestByTs = new Map<number, DecisionEventRecord>();
  for (const r of backtestCloseRecords) {
    if (!backtestByTs.has(r.ts)) backtestByTs.set(r.ts, r);
  }

  const mismatches: ParityMismatch[] = [];
  const knownDeviations: ParityMismatch[] = [];
  const allTs = new Set([...replayByTs.keys(), ...backtestByTs.keys()]);
  let compared = 0;
  let nonInsufficientReplay = 0;
  let nonInsufficientBacktest = 0;
  let confirmedReplay = 0;
  let confirmedBacktest = 0;
  let kindDiffCount = 0;
  let maxBuyScoreDiff = 0;
  let maxSellScoreDiff = 0;

  for (const ts of [...allTs].sort((a, b) => a - b)) {
    const r = replayByTs.get(ts);
    const b = backtestByTs.get(ts);
    if (r === undefined) {
      mismatches.push({
        closeTs: ts,
        kind: "missing-replay",
        replayDecision: null,
        backtestDecision: b?.decision ?? null,
        replayKind: null,
        backtestKind: b !== undefined ? recordKind(b) : null,
        buyScoreDiff: null,
        sellScoreDiff: null,
      });
      continue;
    }
    if (b === undefined) {
      mismatches.push({
        closeTs: ts,
        kind: "missing-backtest",
        replayDecision: r.decision,
        backtestDecision: null,
        replayKind: recordKind(r),
        backtestKind: null,
        buyScoreDiff: null,
        sellScoreDiff: null,
      });
      continue;
    }
    compared += 1;
    if (r.decision !== "INSUFFICIENT_DATA") nonInsufficientReplay += 1;
    if (b.decision !== "INSUFFICIENT_DATA") nonInsufficientBacktest += 1;
    const rKind = recordKind(r);
    const bKind = recordKind(b);
    if (rKind === "CONFIRM") confirmedReplay += 1;
    if (bKind === "CONFIRM") confirmedBacktest += 1;
    if (rKind !== bKind) kindDiffCount += 1;
    const rs = scoreOf(r);
    const bs = scoreOf(b);
    const buyDiff = scoreDiff(rs.buy, bs.buy);
    const sellDiff = scoreDiff(rs.sell, bs.sell);
    if (buyDiff !== null) maxBuyScoreDiff = Math.max(maxBuyScoreDiff, buyDiff);
    if (sellDiff !== null) maxSellScoreDiff = Math.max(maxSellScoreDiff, sellDiff);
    if (r.decision !== b.decision) {
      // (B) lech §3.5 da biet — chi khi ca 3 dong thoi (§7.1):
      // (1) diem khop trong 1e-9, (2) diem dong max(buy,sell) thuoc
      // [70,75), (3) replay thuoc {NO_TRADE, CANCEL} va backtest thuoc
      // {WAIT, CLOSE}. (B)-1 that bai (lech diem) → FAIL ngay, khong
      // dung (B) cho lech diem.
      const scoresMatch =
        buyDiff !== null &&
        sellDiff !== null &&
        buyDiff <= PARITY_SCORE_TOLERANCE &&
        sellDiff <= PARITY_SCORE_TOLERANCE;
      const closeMax = Math.max(
        rs.buy ?? Number.NEGATIVE_INFINITY,
        rs.sell ?? Number.NEGATIVE_INFINITY,
      );
      const closeInHysteresis = closeMax >= 70 && closeMax < 75;
      const candidateOnly =
        (r.decision === "NO_TRADE" || r.decision === "CANCEL") &&
        (b.decision === "WAIT" || b.decision === "CLOSE");
      if (scoresMatch && closeInHysteresis && candidateOnly) {
        knownDeviations.push({
          closeTs: ts,
          kind: "known-deviation",
          replayDecision: r.decision,
          backtestDecision: b.decision,
          replayKind: rKind,
          backtestKind: bKind,
          buyScoreDiff: buyDiff,
          sellScoreDiff: sellDiff,
        });
      } else {
        mismatches.push({
          closeTs: ts,
          kind: "decision",
          replayDecision: r.decision,
          backtestDecision: b.decision,
          replayKind: rKind,
          backtestKind: bKind,
          buyScoreDiff: buyDiff,
          sellScoreDiff: sellDiff,
        });
      }
    } else if (
      buyDiff === null ||
      sellDiff === null ||
      buyDiff > PARITY_SCORE_TOLERANCE ||
      sellDiff > PARITY_SCORE_TOLERANCE
    ) {
      mismatches.push({
        closeTs: ts,
        kind: "score",
        replayDecision: r.decision,
        backtestDecision: b.decision,
        replayKind: rKind,
        backtestKind: bKind,
        buyScoreDiff: buyDiff,
        sellScoreDiff: sellDiff,
      });
    }
  }

  const pass = compared > 0 && mismatches.length === 0;
  return {
    pass,
    verdict: pass ? "PASS" : "FAIL",
    mismatches,
    knownDeviations,
    stats: {
      compared,
      nonInsufficientReplay,
      nonInsufficientBacktest,
      confirmedReplay,
      confirmedBacktest,
      kindDiffCount,
      maxBuyScoreDiff,
      maxSellScoreDiff,
    },
  };
}
