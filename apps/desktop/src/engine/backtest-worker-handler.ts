/**
 * Backtest Worker handler — V11-5 §10 (buoc 9, PR5).
 *
 * Logic chay backtest quyet dinh nam o day (test duoc truc tiep trong
 * Node); `apps/desktop/src/workers/backtest.worker.ts` chi la lop mong
 * noi onmessage -> handler -> postMessage (mau scanner.worker.ts PR4).
 *
 * 2 loai yeu cau:
 * - "run-decision": 1 lan chay executeDecisionBacktest (DecisionService
 *   that + ScoreCalculator that) tren [from, to).
 * - "run-decision-wf": nhu tren + walk-forward rolling (O-V11-5-2:
 *   train 60 ngay / test 15 ngay / truot 15 ngay, co dinh config).
 *   Moi fold chay backtest tren [trainFrom, testTo) — cua train chi de
 *   warm-up chi bao (khong du warm-up thi quyet dinh trong cua test
 *   van la INSUFFICIENT_DATA, ghi ro) — chi so fold chi tinh tren
 *   trade vao trong cua test (entryTs trong [testFrom, testTo)).
 *
 * Tinh toan bang package thuan + adapter that (decision/backtest —
 * khong DOM, khong Tauri). Loi tinh toan -> {type:"error"} de UI hien
 * loi, khong crash app. Ket qua tra ve la du lieu thuan (structured
 * clone duoc qua postMessage).
 */
import type { Candle, ContractSpec, CostModel } from "@goldpulse/core";
import {
  DEFAULT_WALK_FORWARD_CONFIG,
  computeK1Metrics,
  executeDecisionBacktest,
  summarizeWalkForward,
  walkForwardFolds,
  type DecisionBacktestResult,
  type DecisionConfig,
  type SplitRatios,
  type WalkForwardConfig,
  type WalkForwardSummary,
} from "@goldpulse/backtest";
import { RealDecisionEvaluator, createRealScoreFn } from "./decision-backtest-adapter.js";

export interface BacktestWorkerBaseRequest {
  requestId: string;
  symbol: string;
  /** Khung vao lenh, tinh bang phut (vd. M5 = 5). */
  entryTimeframe: number;
  /** Khoang chay [from, to) — epoch ms. */
  from: number;
  to: number;
  /** Nen M1 lich su (da dong). */
  candlesM1: Candle[];
  /** Config chien luoc v1.2.0 (C4). */
  config: DecisionConfig;
  costModel?: CostModel;
  spec?: ContractSpec | null;
  account?: { equity: number; riskPct: number };
  splitRatios?: SplitRatios;
}

export interface BacktestWorkerRunRequest extends BacktestWorkerBaseRequest {
  type: "run-decision";
}

export interface BacktestWorkerWfRequest extends BacktestWorkerBaseRequest {
  type: "run-decision-wf";
  wfConfig?: WalkForwardConfig;
}

export type BacktestWorkerRequest = BacktestWorkerRunRequest | BacktestWorkerWfRequest;

export type BacktestWorkerResponse =
  | {
      type: "result";
      requestId: string;
      result: DecisionBacktestResult;
      /** null khi khong yeu cau walk-forward. */
      wfSummary: WalkForwardSummary | null;
      /** So fold WF bi bo qua vi khong du 630 nen entry (chu yeu fold cuoi bi cat ngan). */
      wfSkippedFolds: number;
    }
  | { type: "error"; requestId: string; message: string };

export function handleBacktestWorkerMessage(msg: BacktestWorkerRequest): BacktestWorkerResponse {
  const { type, requestId } = msg;
  try {
    const scoreFn = createRealScoreFn();
    const runOnce = (from: number, to: number): DecisionBacktestResult => {
      // Moi lan chay can 1 evaluator moi (DecisionService co state
      // machine theo symbol|TF — tai su dung qua 2 lan chay se lech).
      const evaluator = new RealDecisionEvaluator(msg.config);
      return executeDecisionBacktest({
        symbol: msg.symbol,
        entryTimeframe: msg.entryTimeframe,
        from,
        to,
        candlesM1: msg.candlesM1,
        config: msg.config,
        scoreFn,
        evaluator: (input) => evaluator.evaluate(input),
        spec: msg.spec ?? null,
        ...(msg.costModel !== undefined ? { costModel: msg.costModel } : {}),
        ...(msg.account !== undefined ? { account: msg.account } : {}),
        ...(msg.splitRatios !== undefined ? { splitRatios: msg.splitRatios } : {}),
      });
    };

    const result = runOnce(msg.from, msg.to);
    let wfSummary: WalkForwardSummary | null = null;
    let wfSkippedFolds = 0;
    if (type === "run-decision-wf") {
      const folds = walkForwardFolds(msg.candlesM1, msg.wfConfig ?? DEFAULT_WALK_FORWARD_CONFIG);
      // Decision runner can toi thieu 630 nen entry (warm-up 600 + 30
      // nen doan) moi tinh duoc 3 doan — fold cuoi bi cat ngan co the
      // khong du; bo qua fold do (dem lai) thay vi lam hong ca lan chay.
      // Voi cau hinh mac dinh (train 60 ngay) thi train rieng da du nen.
      const tfMs = msg.entryTimeframe * 60_000;
      const foldResults = [];
      for (const fold of folds) {
        const entryBarsEstimate = Math.floor((fold.testToTs - fold.trainFromTs) / tfMs);
        if (entryBarsEstimate < 630) {
          wfSkippedFolds += 1;
          continue;
        }
        const foldRun = runOnce(fold.trainFromTs, fold.testToTs);
        const testTrades = foldRun.trades.filter(
          (t) => t.entryTs >= fold.testFromTs && t.entryTs < fold.testToTs,
        );
        foldResults.push({
          fold,
          metrics: computeK1Metrics(testTrades, {
            equity0: msg.account?.equity ?? 10_000,
          }),
        });
      }
      wfSummary = summarizeWalkForward(foldResults);
    }
    return { type: "result", requestId, result, wfSummary, wfSkippedFolds };
  } catch (err) {
    return {
      type: "error",
      requestId,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
