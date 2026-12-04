import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Candle, ContractSpec } from "@goldpulse/core";
import {
  createDefaultDecisionConfig,
  executeDecisionBacktest,
  metricsToJson,
} from "@goldpulse/backtest";
import { RealDecisionEvaluator, createRealScoreFn } from "./decision-backtest-adapter.js";

/** Doc fixture CSV 45 ngay (65.623 nen M1) — chi dung trong test Node. */
function loadFixture(): Candle[] {
  const raw = readFileSync(
    new URL("../../../../fixtures/xauusd_m1_45d.csv", import.meta.url),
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

describe("RealDecisionEvaluator + executeDecisionBacktest (45 ngay that)", () => {
  it("determinism: 2 lan chay tren fixture that -> trades + metrics_json + events bit-identical", () => {
    const m1 = loadFixture();
    const from = m1[0]?.ts as number;
    const to = (m1[m1.length - 1]?.ts as number) + 60_000;
    const config = createDefaultDecisionConfig("cfg-adapter-test", "Test v1.2.0", from);
    // Moi lan chay can 1 evaluator moi (DecisionService co state machine
    // theo symbol|TF — tai su dung qua 2 lan chay se lech trang thai).
    const runFresh = () => {
      const evaluator = new RealDecisionEvaluator(config);
      return executeDecisionBacktest({
        symbol: "XAUUSD",
        entryTimeframe: 15,
        from,
        to,
        candlesM1: m1,
        config,
        scoreFn: createRealScoreFn(),
        evaluator: (input) => evaluator.evaluate(input),
        spec: XAU_SPEC,
      });
    };
    const r1 = runFresh();
    const r2 = runFresh();
    expect(r1.trades).toEqual(r2.trades);
    expect(metricsToJson(r1.metrics)).toBe(metricsToJson(r2.metrics));
    expect(r1.decisionEvents).toEqual(r2.decisionEvents);
    expect(r1.dataFingerprint).toBe(r2.dataFingerprint);
    expect(r1.configFingerprint).toBe(r2.configFingerprint);
  }, 30_000);

  it("records dung schema C2; 200 nen dau INSUFFICIENT_DATA (warm-up); sau warm-up co diem that", () => {
    const m1 = loadFixture();
    const from = m1[0]?.ts as number;
    const to = (m1[m1.length - 1]?.ts as number) + 60_000;
    const config = createDefaultDecisionConfig("cfg-adapter-test", "Test v1.2.0", from);
    const evaluator = new RealDecisionEvaluator(config);
    const r = executeDecisionBacktest({
      symbol: "XAUUSD",
      entryTimeframe: 15,
      from,
      to,
      candlesM1: m1,
      config,
      scoreFn: createRealScoreFn(),
      evaluator: (input) => evaluator.evaluate(input),
      spec: XAU_SPEC,
    });
    // Schema C2: moi record co id/kind, symbol, timeframe M15, version v1.2.0.
    expect(r.decisionEvents.length).toBeGreaterThanOrEqual(4000);
    expect(
      r.decisionEvents.every(
        (e) =>
          e.symbol === "XAUUSD" &&
          e.timeframe === "M15" &&
          e.strategyVersion === "v1.2.0" &&
          typeof e.id === "string" &&
          e.id.length > 0,
      ),
    ).toBe(true);
    const closes = r.decisionEvents
      .filter((e) => e.reasons[0] === "CLOSE")
      .sort((a, b) => a.ts - b.ts);
    expect(closes.length).toBeGreaterThan(4000);
    // 200 nen dau: chua du warm-up entry (200 nen) -> INSUFFICIENT_DATA.
    expect(closes.slice(0, 200).every((e) => e.decision === "INSUFFICIENT_DATA")).toBe(true);
    // M15 tren fixture 45 ngay: KHONG co CONFIRM nao — warm-up HTF doi
    // H4 du 600 nen (TC-30) = 100 ngay M1, fixture chi co 270 nen H4
    // (xem ADR-0053 muc PR3). Day la tinh chat cua engine, khong phai
    // bug adapter: moi nen deu INSUFFICIENT_DATA/WARMUP.
    expect(r.confirmedCount).toBe(0);
    expect(r.trades).toHaveLength(0);
    expect(closes.every((e) => e.decision === "INSUFFICIENT_DATA")).toBe(true);
    expect(r.assumptionLines).toContain(
      "Backtest đánh giá quyết định tại nến đóng; không mô phỏng PRE trong nến.",
    );
  }, 30_000);

  it("entry M5 tren 45 ngay: sau warm-up HTF (25 ngay) co quyet dinh that + CONFIRM -> trade D-63", () => {
    const m1 = loadFixture();
    const from = m1[0]?.ts as number;
    const to = (m1[m1.length - 1]?.ts as number) + 60_000;
    const config = createDefaultDecisionConfig("cfg-adapter-test", "Test v1.2.0", from);
    const evaluator = new RealDecisionEvaluator(config);
    const r = executeDecisionBacktest({
      symbol: "XAUUSD",
      entryTimeframe: 5,
      from,
      to,
      candlesM1: m1,
      config,
      scoreFn: createRealScoreFn(),
      evaluator: (input) => evaluator.evaluate(input),
      spec: XAU_SPEC,
    });
    const closes = r.decisionEvents
      .filter((e) => e.reasons[0] === "CLOSE")
      .sort((a, b) => a.ts - b.ts);
    expect(closes.length).toBeGreaterThan(13000);
    // Warm-up M5: H1 can 600 nen = 25 ngay = 7.200 nen M5. 7.000 nen
    // dau chac chan INSUFFICIENT_DATA; sau moc 7.200 da so la WAIT
    // (quyet dinh that, co diem).
    expect(closes.slice(0, 7000).every((e) => e.decision === "INSUFFICIENT_DATA")).toBe(true);
    const afterWarmup = closes.slice(7200);
    expect(afterWarmup.length).toBeGreaterThan(5000);
    const withScores = afterWarmup.filter(
      (e) => e.buyScore !== null && e.sellScore !== null,
    ).length;
    expect(withScores / afterWarmup.length).toBeGreaterThan(0.5);
    expect(afterWarmup.some((e) => e.decision !== "INSUFFICIENT_DATA")).toBe(true);
    // Co CONFIRM that -> trade voi plan D-63 hop le (rr >= 1,5; size > 0).
    expect(r.confirmedCount).toBeGreaterThan(0);
    expect(r.trades.length).toBeGreaterThan(0);
    for (const t of r.trades) {
      expect(t.size).not.toBeNull();
      expect((t.size as number) > 0).toBe(true);
      expect(t.stopLoss).toBeDefined();
      expect(t.takeProfit).toBeDefined();
      expect(t.pnlMoney).not.toBeNull();
      // decisionId cua plan that: `dec-<symbol>-<closeTs>-<side>`
      // (DecisionService tu sinh — khac dinh dang record C2
      // `symbol|M15|ts|CONFIRM` cua decisionEventId).
      expect(t.decisionId).toMatch(/^dec-XAUUSD-\d+-(BUY|SELL)$/);
      expect(t.planId).toMatch(/^plan-dec-XAUUSD-\d+-(BUY|SELL)$/);
    }
    // K1 3 doan nhat quan: tong trade 3 doan + excluded = tong trade.
    expect(
      r.segments.train.totalTrades +
        r.segments.validation.totalTrades +
        r.segments.oos.totalTrades +
        r.segments.excludedTrades,
    ).toBe(r.metrics.totalTrades);
  }, 60_000);
});
