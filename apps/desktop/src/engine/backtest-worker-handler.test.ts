/**
 * Backtest Worker handler — test don vi (Node, khong can Worker that).
 * Fixture M1 tong hop xac dinh (khong doc file); entry M5.
 */
import { describe, expect, it } from "vitest";
import type { Candle, ContractSpec } from "@goldpulse/core";
import { createDefaultDecisionConfig } from "@goldpulse/backtest";
import {
  handleBacktestWorkerMessage,
  type BacktestWorkerRequest,
} from "./backtest-worker-handler.js";

function syntheticM1(count: number): Candle[] {
  const start = 1792022400000;
  const out: Candle[] = [];
  for (let i = 0; i < count; i++) {
    const base = 2000 + i * 0.01 + Math.sin(i / 10) * 2;
    out.push({
      ts: start + i * 60_000,
      o: base,
      h: base + 0.5,
      l: base - 0.5,
      c: base + 0.2,
      v: 0,
      closed: true,
    });
  }
  return out;
}

const XAU_SPEC: ContractSpec = {
  symbol: "XAUUSD",
  brokerSymbol: "XAUUSD",
  tickSize: 0.01,
  tickValue: 1,
  contractSize: 100,
  volumeMin: 0.01,
  volumeMax: 10,
  volumeStep: 0.01,
  quoteCurrency: "USD",
  accountCurrency: "USD",
  source: "preset",
  verifiedByUser: false,
  fetchedAt: 0,
};

describe("handleBacktestWorkerMessage", () => {
  it("run-decision: tra ket qua that (DecisionService + runner that) tren fixture tong hop", () => {
    // Can toi thieu 630 nen entry M5 (warm-up 600 + 30) -> 3.500 nen M1.
    const m1 = syntheticM1(3500);
    const from = m1[0]!.ts;
    const to = m1[m1.length - 1]!.ts + 60_000;
    const config = createDefaultDecisionConfig("cfg-worker-test", "Test v1.2.0", from);
    const req: BacktestWorkerRequest = {
      type: "run-decision",
      requestId: "req-1",
      symbol: "XAUUSD",
      entryTimeframe: 5,
      from,
      to,
      candlesM1: m1,
      config,
      spec: XAU_SPEC,
    };
    const res = handleBacktestWorkerMessage(req);
    expect(res.type).toBe("result");
    if (res.type !== "result") return;
    expect(res.requestId).toBe("req-1");
    expect(res.wfSummary).toBeNull();
    expect(res.wfSkippedFolds).toBe(0);
    // 3.500 nen M1 -> 700 nen M5 da dong, 1 record / nen.
    expect(res.result.decisionEvents).toHaveLength(700);
    expect(res.result.trades).toHaveLength(0);
    expect(res.result.strategyVersion).toBe("v1.2.0");
    expect(res.result.dataFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(res.result.assumptionLines).toContain("Chưa mô hình hóa funding/overnight");
  }, 60_000);

  it("run-decision-wf: fold chay duoc (wfConfig nho) + summary co cau truc; fold cuoi thieu nen bi bo qua", () => {
    // 6.000 nen M1 (~4,2 ngay) + wfConfig 2/1/1 ngay, warmup 100 nen
    // -> 3 fold, fold cuoi chi co 604 nen M5 (< 630) nen bi bo qua.
    const m1 = syntheticM1(6000);
    const from = m1[0]!.ts;
    const to = m1[m1.length - 1]!.ts + 60_000;
    const config = createDefaultDecisionConfig("cfg-worker-wf-test", "Test v1.2.0", from);
    const req: BacktestWorkerRequest = {
      type: "run-decision-wf",
      requestId: "req-wf",
      symbol: "XAUUSD",
      entryTimeframe: 5,
      from,
      to,
      candlesM1: m1,
      config,
      spec: XAU_SPEC,
      wfConfig: { trainDays: 2, testDays: 1, stepDays: 1, warmupCandles: 100 },
    };
    const res = handleBacktestWorkerMessage(req);
    expect(res.type).toBe("result");
    if (res.type !== "result") return;
    expect(res.wfSummary).not.toBeNull();
    expect(res.wfSummary!.totalFolds).toBe(2);
    expect(res.wfSummary!.folds).toHaveLength(2);
    expect(res.wfSkippedFolds).toBe(1);
    expect(res.wfSummary!.stabilityNote).toBeTruthy();
  }, 120_000);

  it("run-decision-wf tren du lieu ngan: 0 fold, summary rong (khong throw)", () => {
    const m1 = syntheticM1(3500);
    const from = m1[0]!.ts;
    const to = m1[m1.length - 1]!.ts + 60_000;
    const config = createDefaultDecisionConfig("cfg-worker-wf-short", "Test v1.2.0", from);
    const req: BacktestWorkerRequest = {
      type: "run-decision-wf",
      requestId: "req-wf-short",
      symbol: "XAUUSD",
      entryTimeframe: 5,
      from,
      to,
      candlesM1: m1,
      config,
      spec: XAU_SPEC,
    };
    const res = handleBacktestWorkerMessage(req);
    expect(res.type).toBe("result");
    if (res.type !== "result") return;
    expect(res.wfSummary).not.toBeNull();
    expect(res.wfSummary!.totalFolds).toBe(0);
    expect(res.wfSummary!.aggregate).toBeNull();
    expect(res.wfSkippedFolds).toBe(0);
  }, 60_000);

  it("khoang chay khong hop le -> {type:'error'} (khong throw ra ngoai)", () => {
    const m1 = syntheticM1(600);
    const config = createDefaultDecisionConfig("cfg-worker-err", "Test v1.2.0", m1[0]!.ts);
    const req: BacktestWorkerRequest = {
      type: "run-decision",
      requestId: "req-err",
      symbol: "XAUUSD",
      entryTimeframe: 5,
      from: m1[0]!.ts + 60_000,
      to: m1[0]!.ts,
      candlesM1: m1,
      config,
      spec: XAU_SPEC,
    };
    const res = handleBacktestWorkerMessage(req);
    expect(res.type).toBe("error");
    if (res.type !== "error") return;
    expect(res.requestId).toBe("req-err");
    expect(res.message).toBeTruthy();
  });
});
