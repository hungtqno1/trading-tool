/**
 * DecisionBacktestRunner — V11-5 §3 (buoc 5).
 *
 * Chay quyet dinh tren nen lich su da dong, 1 lan danh gia / nen dong:
 * - Moi nen dong: builder lap snapshot chi bao + regime (3 khung) ->
 *   ScoreFn (C1) -> DecisionEvaluator (Gate 9 cong + may trang thai
 *   PRE→CONFIRM/CANCEL cua V11-4b, o muc nen dong) -> 1 record
 *   decision_events (C2) / nen.
 * - CONFIRM: mo lenh o gia MO nen sau (TC-21), Entry/SL/TP/size tu
 *   Trade Plan D-63 (C3). Khong co nen sau -> unfilledCount++.
 * - Thoat theo NEN (TC-22, §2.2 — dung chung exitAtCandleClose voi
 *   runner cu): SL truoc khi ca SL va TP cung cham trong 1 nen
 *   (ambiguous=true). Thoat cuoi khoang: gia dong nen cuoi (END).
 * - Chi phi (§1.2): gia vao/ra da ap slippage + spread/2 qua CostModel;
 *   fee tru o luc dong (feePerTrade). PnL tien = pnlMoney(...) - fee.
 *   SPEC_MISSING (D-20): van mo phong o muc tin hieu (diem, huong,
 *   SL/TP theo gia) nhung size = null, pnlMoney/pnlR = null, pnl theo
 *   1 don vi gia; chi so tien trong bao cao hien "—".
 * - SIZE_REJECTED (size < volumeMin): khong mo lenh, dem rieng
 *   (sizeRejectedCount) — khong phai trade, khong vao metrics.
 * - CANCEL (TC-28): dem rieng (cancelledCount), KHONG bao gio la trade.
 * - 1 vi the mo tai 1 thoi diem / symbol+TF. Gate 7 (rui ro) khong ap
 *   trong backtest: risk=null + riskEnforce=false o evaluator (gioi han
 *   ngay / so vi the toi da la moi quan tam cua realtime/paper, khong
 *   phai input cua backtest) — xem ADR-0053 muc PR3.
 *
 * GIOI HAN DA NEU RO (§3.5): backtest KHONG mo phong PRE trong nen
 * (khong co tick that intrabar) — moi nen dong chi danh gia trang thai
 * CUOI nen (CONFIRM/CANCEL/WAIT). Candidate KHONG giu qua nen dong
 * (DecisionService xoa candidate o moi lan dong nen — giong realtime).
 * Bao cao luon kem dong: "Backtest đánh giá quyết định tại nến đóng;
 * không mô phỏng PRE trong nến." + "Không phải khuyến nghị đầu tư."
 *
 * KHONG look-ahead: moi phep tinh tai nen i chi dung du lieu toi nen i
 * (builder snapshotAt + HTF chi dung nen da dong truoc moc dong nen i);
 * CONFIRM chi mo lenh o nen SAU. Vi pham = Critical.
 */

import {
  CandleAggregator,
  DEFAULT_COST_MODEL,
  applyEntryCost,
  applyExitCost,
  computeTradeCosts,
  pnlMoney,
  pnlR,
} from "@goldpulse/core";
import type { Candle, ContractSpec, CostModel, DecisionEventRecord } from "@goldpulse/core";
import { mtfRequiredTimeframes } from "@goldpulse/mtf";
import { configFingerprint, dataFingerprint, FILL_MODEL_VERSION } from "./fingerprint.js";
import { computeK1Metrics, type K1Metrics } from "./metrics.js";
import { exitAtCandleClose, type BacktestTrade } from "./runner.js";
import { buildAssumptionLines } from "./report-store.js";
import {
  DEFAULT_SPLIT_RATIOS,
  buildThreeSegmentReport,
  splitSegments,
  type SplitRatios,
  type ThreeSegmentReport,
} from "./splits.js";
import { DecisionIndicatorBuilder } from "./decision-indicators.js";
import {
  decisionWeightsOf,
  type DecisionConfig,
  type DecisionEvaluator,
  type DecisionTradePlan,
  type ScoreFn,
} from "./scoring.js";

/** Nhan chay dong bo (run() chi boc Promise theo interface cu). */

export interface DecisionBacktestTrade extends BacktestTrade {
  /** Id record CONFIRM (decision_events) sinh ra lenh nay. */
  decisionId: string;
  /** Id Trade Plan D-63; null khi khong co plan (khong xay ra o CONFIRM). */
  planId: string | null;
  /** Lot da khop; null khi SPEC_MISSING (mo phong o muc tin hieu). */
  size: number | null;
  /** PnL tien net-of-cost (da tru fee); null khi SPEC_MISSING. */
  pnlMoney: number | null;
  /** PnL theo R (pnlMoney / riskAmount); null khi SPEC_MISSING. */
  pnlR: number | null;
  /** Chi phi phan tach (tien); null khi SPEC_MISSING. */
  costs: { spread: number; slippage: number; fee: number } | null;
  /** Ly do size null: "SPEC_MISSING" | "SIZE_REJECTED" | null. */
  sizeMissingReason: "SPEC_MISSING" | "SIZE_REJECTED" | null;
}

export interface DecisionBacktestResult {
  trades: DecisionBacktestTrade[];
  /** Toan bo records decision_events (C2) cua lan chay. */
  decisionEvents: DecisionEventRecord[];
  /** K1 tong (toan khoang chay). */
  metrics: K1Metrics;
  /** K1 3 doan train/validation/OOS + chenh lech OOS vs in-sample. */
  segments: ThreeSegmentReport;
  preCount: number;
  confirmedCount: number;
  /** TC-28: CANCEL ghi rieng, khong bao gio la trade. */
  cancelledCount: number;
  ambiguousCount: number;
  unfilledCount: number;
  sizeRejectedCount: number;
  costModel: CostModel;
  strategyVersion: string;
  /** Version mo hinh khop lenh (§6: "v11.5.0"). */
  fillModelVersion: string;
  dataFingerprint: string;
  configFingerprint: string;
  /** Ti le chia 3 doan (O-V11-5-2: 60/20/20) — ghi ca vao fingerprint (R7 QC PR2 L-02). */
  splitRatios: SplitRatios;
  /** Dong gia dinh hien tren bao cao + CSV (chi phi, SPEC_MISSING, gioi han §3.5). */
  assumptionLines: string[];
  /** Gioi han §3.5 — hien thi nguyen van tren bao cao. */
  note: string;
}

export interface DecisionBacktestConfig {
  symbol: string;
  /** Khung vao lenh, tinh bang phut (vd. M15 = 15, H1 = 60, D1 = 1440). */
  entryTimeframe: number;
  /** Khoang chay [from, to) — epoch ms. */
  from: number;
  to: number;
  /** Nen M1 lich su, nguon su that duy nhat (nen da dong, sap theo ts). */
  candlesM1: readonly Candle[];
  /** Config chien luoc v1.2.0 (C4). */
  config: DecisionConfig;
  /** Ham cham diem (C1) — that: calculateScores; test: stub. */
  scoreFn: ScoreFn;
  /** Gate + may trang thai (C2/C3) — that: DecisionService; test: stub. */
  evaluator: DecisionEvaluator;
  /** Cost model (D-3); mac dinh spread null / slippage 0 / fee 0. */
  costModel?: CostModel;
  /** Spec hop dong da kiem tra dung duoc; null = SPEC_MISSING. */
  spec?: ContractSpec | null;
  /** Von + % rui ro moi lenh; mac dinh equity 10_000, riskPct 0,005 (D-2 paper). */
  account?: { equity: number; riskPct: number };
  /** Ti le chia 3 doan; mac dinh 60/20/20 (O-V11-5-2). */
  splitRatios?: SplitRatios;
}

/** Dong gioi han §3.5 — bao cao nao cung phai hien thi nguyen van. */
export const DECISION_RUNNER_LIMIT_NOTE =
  "Backtest đánh giá quyết định tại nến đóng; không mô phỏng PRE trong nến.";

/** Loai volume tu nen M1: "unknown" hoac thieu -> "none" (giong realtime). */
export function volumeKindOf(candles: readonly Candle[]): "exchange" | "tick" | "none" {
  const first = candles[0];
  const kind = first?.volumeKind;
  if (kind === "exchange" || kind === "tick" || kind === "none") return kind;
  return "none";
}

interface OpenDecisionPosition {
  decisionId: string;
  planId: string | null;
  side: "BUY" | "SELL";
  entryTs: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  size: number | null;
  sizeMissingReason: "SPEC_MISSING" | "SIZE_REJECTED" | null;
  plan: DecisionTradePlan;
}

export class DecisionBacktestRunner {
  async run(config: DecisionBacktestConfig): Promise<DecisionBacktestResult> {
    return executeDecisionBacktest(config);
  }
}

export function executeDecisionBacktest(config: DecisionBacktestConfig): DecisionBacktestResult {
  const { symbol, entryTimeframe } = config;
  if (!Number.isInteger(entryTimeframe) || entryTimeframe < 1) {
    throw new Error(
      `[decision-runner] Khung vao lenh phai la so nguyen >= 1 phut (nhan duoc ${entryTimeframe})`,
    );
  }
  if (!Number.isFinite(config.from) || !Number.isFinite(config.to) || config.from >= config.to) {
    throw new RangeError("[decision-runner] Khoang chay [from, to) khong hop le");
  }
  const costModel = config.costModel ?? DEFAULT_COST_MODEL;
  const spec = config.spec ?? null;
  const account = config.account ?? { equity: 10_000, riskPct: 0.005 };
  if (!Number.isFinite(account.equity) || account.equity <= 0) {
    throw new RangeError("[decision-runner] equity phai la so huu han > 0");
  }
  if (!Number.isFinite(account.riskPct) || account.riskPct <= 0 || account.riskPct >= 1) {
    throw new RangeError("[decision-runner] riskPct phai trong (0, 1)");
  }
  const splitRatios = config.splitRatios ?? DEFAULT_SPLIT_RATIOS;
  const tfMs = entryTimeframe * 60_000;

  // Nen M1 trong [from, to), sap theo ts; loai nen missing (khong co gia
  // that) — giong runner cu.
  const m1 = [...config.candlesM1]
    .filter(
      (c) =>
        c.ts >= config.from && c.ts < config.to && !(c.missing === true && c.gapFilled !== true),
    )
    .sort((a, b) => a.ts - b.ts);
  if (m1.length === 0) {
    throw new RangeError("[decision-runner] Khong co nen M1 trong khoang chay");
  }
  const lastM1CloseTs = m1[m1.length - 1]!.ts + 60_000;

  // Gop M1 -> khung vao lenh + cac khung HTF trong ma tran (can epoch —
  // giong Hub). Chi giu nen da dong that (moc dong <= moc dong M1 cuoi).
  const entryBars = CandleAggregator.aggregate(m1, entryTimeframe).filter(
    (b) => b.ts + tfMs <= lastM1CloseTs,
  );
  if (entryBars.length === 0) {
    throw new RangeError("[decision-runner] Khong co nen entry da dong trong khoang chay");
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

  const trades: DecisionBacktestTrade[] = [];
  const decisionEvents: DecisionEventRecord[] = [];
  let preCount = 0;
  let confirmedCount = 0;
  let cancelledCount = 0;
  let unfilledCount = 0;
  let sizeRejectedCount = 0;
  const position: { current: OpenDecisionPosition | null } = { current: null };

  const closePosition = (
    bar: Candle,
    exitPrice: number,
    reason: "SL" | "TP" | "END",
    ambiguous: boolean,
  ): void => {
    const current = position.current;
    if (current === null) return;
    const exitTs = bar.ts + tfMs;
    const dir = current.side === "BUY" ? 1 : -1;
    const pnl = (exitPrice - current.entryPrice) * dir;
    let pnlMoneyValue: number | null = null;
    let pnlRValue: number | null = null;
    let costs: DecisionBacktestTrade["costs"] = null;
    if (spec !== null && current.size !== null) {
      const grossMoney = pnlMoney(current.entryPrice, exitPrice, current.side, current.size, spec);
      pnlMoneyValue = grossMoney - costModel.feePerTrade;
      pnlRValue = pnlR(pnlMoneyValue, current.plan.riskAmount);
      const breakdown = computeTradeCosts(
        current.entryPrice,
        exitPrice,
        current.side,
        current.size,
        spec,
        costModel,
      );
      costs = {
        spread: breakdown.spreadCost,
        slippage: breakdown.slippageCost,
        fee: breakdown.fee,
      };
    }
    trades.push({
      entryTs: current.entryTs,
      exitTs,
      entryPrice: current.entryPrice,
      exitPrice,
      pnl,
      side: current.side,
      exitReason: reason,
      stopLoss: current.stopLoss,
      takeProfit: current.takeProfit,
      ambiguous,
      decisionId: current.decisionId,
      planId: current.planId,
      size: current.size,
      pnlMoney: pnlMoneyValue,
      pnlR: pnlRValue,
      costs,
      sizeMissingReason: current.sizeMissingReason,
    });
    position.current = null;
  };

  for (let i = 0; i < entryBars.length; i++) {
    const bar = entryBars[i] as Candle;
    const closeTs = bar.ts + tfMs;

    // 1) Thoat truoc (TC-22): vi the mo o nen sau nen CONFIRM khong bao
    // gio bi danh gia tren nen CONFIRM, va CONFIRM o nen nay mo duoc
    // lenh moi ngay sau khi vi the cu thoat o cung nen do.
    if (position.current !== null) {
      const exit = exitAtCandleClose(
        bar,
        position.current.side,
        position.current.stopLoss,
        position.current.takeProfit,
        costModel,
      );
      if (exit !== null) {
        closePosition(bar, exit.exitPrice, exit.reason, exit.ambiguous);
      }
    }

    // 2) Danh gia quyet dinh tai nen dong nay (khong mo phong PRE trong nen).
    const snap = builder.snapshotAt(i);
    const scores = config.scoreFn(snap.scoreInput);
    const out = config.evaluator({
      symbol,
      timeframeMinutes: entryTimeframe,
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
    });
    decisionEvents.push(...out.records);
    for (const ev of out.emitted) {
      if (ev.kind === "PRE") preCount += 1;
      else if (ev.kind === "CONFIRM") confirmedCount += 1;
      else if (ev.kind === "CANCEL") cancelledCount += 1;
    }

    // 3) CONFIRM -> mo lenh o gia MO nen sau (TC-21). 1 vi the tai 1
    // thoi diem: CONFIRM trong luc co vi the van dem vao confirmedCount
    // (o buoc 2) nhung khong mo them lenh.
    const isConfirm = (out.decision === "BUY" || out.decision === "SELL") && out.plan !== null;
    if (!isConfirm || position.current !== null) continue;
    const plan = out.plan as DecisionTradePlan;
    const side = out.decision as "BUY" | "SELL";
    if (plan.size === null && plan.sizeMissingReason === "SIZE_REJECTED") {
      // Size < volumeMin: khong mo lenh, ghi ly do (khong phai trade).
      sizeRejectedCount += 1;
      continue;
    }
    const nextBar = entryBars[i + 1];
    if (nextBar === undefined) {
      unfilledCount += 1;
      continue;
    }
    const entryPrice = applyEntryCost(side, nextBar.o, costModel);
    position.current = {
      decisionId: plan.decisionId,
      planId: plan.id,
      side,
      entryTs: nextBar.ts,
      entryPrice,
      stopLoss: plan.sl,
      takeProfit: plan.tp1,
      size: plan.size,
      sizeMissingReason: plan.sizeMissingReason,
      plan,
    };
  }

  // 4) Thoat o cuoi khoang chay (END) theo gia dong nen cuoi (da ap chi phi).
  const lastBar = entryBars[entryBars.length - 1] as Candle;
  if (position.current !== null) {
    closePosition(
      lastBar,
      applyExitCost(position.current.side, lastBar.c, costModel),
      "END",
      false,
    );
  }

  const ambiguousCount = trades.filter((t) => t.ambiguous).length;
  const metrics = computeK1Metrics(trades, { equity0: account.equity });
  const split = splitSegments(entryBars, splitRatios);
  const segments = buildThreeSegmentReport(trades, split, { equity0: account.equity });
  const dataFp = dataFingerprint(m1, { symbol, timeframe: `M${entryTimeframe}` });
  const configFp = configFingerprint({
    config: config.config,
    costModel,
    splitRatios,
    account: { equity: account.equity, riskPct: account.riskPct },
    spec: spec === null ? "SPEC_MISSING" : spec.symbol,
    fillModelVersion: FILL_MODEL_VERSION,
  });
  const hasSpecMissing = trades.some((t) => t.sizeMissingReason === "SPEC_MISSING");
  const assumptionLines = [
    ...buildAssumptionLines(costModel),
    DECISION_RUNNER_LIMIT_NOTE,
    `Chia 3 đoạn: train ${Math.round(splitRatios.train * 100)}% / validation ${Math.round(splitRatios.validation * 100)}% / OOS ${Math.round(splitRatios.oos * 100)}%.`,
    `Mô hình khớp lệnh ${FILL_MODEL_VERSION} (vào lệnh tại giá mở nến sau, thoát theo nến, SL trước khi chạm cả SL+TP).`,
    "Không phải khuyến nghị đầu tư.",
  ];
  if (hasSpecMissing) {
    assumptionLines.push(
      "Một số lệnh thiếu thông số hợp đồng (SPEC_MISSING): chỉ mô phỏng ở mức tín hiệu, chỉ số tiền hiển thị “—”.",
    );
  }

  return {
    trades,
    decisionEvents,
    metrics,
    segments,
    preCount,
    confirmedCount,
    cancelledCount,
    ambiguousCount,
    unfilledCount,
    sizeRejectedCount,
    costModel,
    strategyVersion: config.config.version,
    fillModelVersion: FILL_MODEL_VERSION,
    dataFingerprint: dataFp,
    configFingerprint: configFp,
    splitRatios,
    assumptionLines,
    note: DECISION_RUNNER_LIMIT_NOTE,
  };
}
