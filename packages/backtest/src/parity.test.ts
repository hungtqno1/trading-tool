/**
 * TC-36 parity harness — test don vi (packages/backtest).
 *
 * compareParity: fabricate record (khong can fixture that).
 * executeReplay: stub ReplayEvaluator (khong can DecisionService that) —
 * kiem co che driver: 4 tick/nen, 1 record dong nen/nen, dem PRE/CONFIRM.
 * Test tich hop that (DecisionService that vs runner that, fixture 45
 * ngay) o apps/desktop/src/engine/tc36-parity.test.ts.
 */
import { describe, expect, it } from "vitest";
import type { Candle, DecisionEventRecord } from "@goldpulse/core";
import {
  PARITY_SCORE_TOLERANCE,
  compareParity,
  executeReplay,
  type ReplayEvaluator,
  type ReplayTickInput,
} from "./parity.js";
import { createDefaultDecisionConfig } from "./scoring.js";
import type {
  DecisionEvalInput,
  DecisionEvalOutput,
  DecisionScoreOutput,
  ScoreFn,
} from "./scoring.js";

/** Stub ScoreFn: tra diem dung san (khong phu thuoc @goldpulse/decision). */
const stubScoreFn: ScoreFn = (input): DecisionScoreOutput => ({
  buyScore: input.warmupReady ? 50 : 0,
  sellScore: input.warmupReady ? 40 : 0,
  breakdownBuy: { trend: 50, momentum: 50, volume: 0, structure: 50, volatility: 50, mtf: 50 },
  breakdownSell: { trend: 40, momentum: 40, volume: 0, structure: 40, volatility: 40, mtf: 40 },
  applicableGroups: ["trend", "momentum", "structure", "volatility", "mtf"],
  insufficientData: !input.warmupReady,
  insufficientReason: input.warmupReady ? null : "warmup",
  structureBuy: { s1: false, s2: false, s3: false },
  structureSell: { s1: false, s2: false, s3: false },
  spreadFactor: 1,
});

function rec(
  ts: number,
  decision: string,
  buyScore: number,
  sellScore: number,
  kind: "PRE" | "CONFIRM" | "CANCEL" | "CLOSE",
): DecisionEventRecord {
  return {
    id: `XAUUSD|M5|${ts}|${kind}`,
    symbol: "XAUUSD",
    timeframe: "M5",
    ts,
    decision,
    buyScore,
    sellScore,
    regime: "RANGE",
    reasons: [kind],
    strategyVersion: "v1.2.0",
    dataSnapshotId: null,
  };
}

describe("compareParity", () => {
  it("pass khi 2 phia khop hoan toan (decision + score)", () => {
    const a = [rec(1000, "WAIT", 50, 40, "CLOSE"), rec(2000, "BUY", 80, 30, "CONFIRM")];
    const b = [rec(1000, "WAIT", 50, 40, "CLOSE"), rec(2000, "BUY", 80, 30, "CONFIRM")];
    const c = compareParity(a, b);
    expect(c.verdict).toBe("PASS");
    expect(c.mismatches).toHaveLength(0);
    expect(c.stats.compared).toBe(2);
    expect(c.stats.nonInsufficientReplay).toBe(2);
    expect(c.stats.confirmedBacktest).toBe(1);
    expect(c.stats.maxBuyScoreDiff).toBe(0);
  });

  it("pass khi score lech trong dung sai 1e-9; fail khi vuot dung sai", () => {
    const a = [rec(1000, "WAIT", 50, 40, "CLOSE")];
    const within = [rec(1000, "WAIT", 50 + PARITY_SCORE_TOLERANCE / 2, 40, "CLOSE")];
    expect(compareParity(a, within).verdict).toBe("PASS");
    const over = [rec(1000, "WAIT", 50 + PARITY_SCORE_TOLERANCE * 2, 40, "CLOSE")];
    const c = compareParity(a, over);
    expect(c.verdict).toBe("FAIL");
    expect(c.mismatches).toHaveLength(1);
    expect(c.mismatches[0]?.kind).toBe("score");
    expect(c.mismatches[0]?.closeTs).toBe(1000);
  });

  it("fail khi decision lech nhau (du score khop)", () => {
    const a = [rec(1000, "BUY", 80, 30, "CONFIRM")];
    const b = [rec(1000, "WAIT", 80, 30, "CLOSE")];
    const c = compareParity(a, b);
    expect(c.verdict).toBe("FAIL");
    expect(c.mismatches[0]?.kind).toBe("decision");
    expect(c.mismatches[0]?.replayDecision).toBe("BUY");
    expect(c.mismatches[0]?.backtestDecision).toBe("WAIT");
  });

  it("fail khi thieu record 1 phia (missing-replay / missing-backtest)", () => {
    const a = [rec(1000, "WAIT", 50, 40, "CLOSE"), rec(2000, "WAIT", 50, 40, "CLOSE")];
    const b = [rec(1000, "WAIT", 50, 40, "CLOSE")];
    const c1 = compareParity(a, b);
    expect(c1.verdict).toBe("FAIL");
    expect(c1.mismatches[0]?.kind).toBe("missing-backtest");
    expect(c1.mismatches[0]?.closeTs).toBe(2000);
    const c2 = compareParity(b, a);
    expect(c2.mismatches[0]?.kind).toBe("missing-replay");
  });

  it("pass khi chi kind lech (CANCEL vs CLOSE) — cung decision + score; dem kindDiffCount", () => {
    const a = [rec(1000, "NO_TRADE", 60, 55, "CANCEL")];
    const b = [rec(1000, "NO_TRADE", 60, 55, "CLOSE")];
    const c = compareParity(a, b);
    expect(c.verdict).toBe("PASS");
    expect(c.pass).toBe(true);
    expect(c.stats.kindDiffCount).toBe(1);
  });

  it("(B) pass — ca 4 to hop replay {NO_TRADE, CANCEL} x backtest {WAIT, CLOSE}, diem khop + diem dong trong [70,75)", () => {
    // Sell 70,59 (3 nen lech that) + buy 73,24 (1 nen lech that).
    const combos: Array<[string, string, number, number, "CANCEL" | "CLOSE"]> = [
      ["NO_TRADE", "WAIT", 28.24, 70.59, "CANCEL"],
      ["NO_TRADE", "CLOSE", 28.24, 70.59, "CANCEL"],
      ["CANCEL", "WAIT", 28.24, 70.59, "CANCEL"],
      ["CANCEL", "CLOSE", 73.24, 30, "CANCEL"],
    ];
    for (const [replayDecision, backtestDecision, buy, sell, replayKind] of combos) {
      const a = [rec(1000, replayDecision, buy, sell, replayKind)];
      const b = [rec(1000, backtestDecision, buy, sell, "CLOSE")];
      const c = compareParity(a, b);
      expect(c.verdict).toBe("PASS");
      expect(c.pass).toBe(true);
      expect(c.mismatches).toHaveLength(0);
      expect(c.knownDeviations).toHaveLength(1);
      expect(c.knownDeviations[0]?.kind).toBe("known-deviation");
      expect(c.knownDeviations[0]?.closeTs).toBe(1000);
      expect(c.knownDeviations[0]?.replayDecision).toBe(replayDecision);
      expect(c.knownDeviations[0]?.backtestDecision).toBe(backtestDecision);
      expect(c.knownDeviations[0]?.buyScoreDiff).toBe(0);
      expect(c.knownDeviations[0]?.sellScoreDiff).toBe(0);
    }
  });

  it("FAIL khi lech diem > 1e-9 — (B)-1 that bai, ke ca khi cap quyet dinh thuoc tap (B)-3", () => {
    // Decision khac nhau thuoc tap (B)-3 NHUNG lech diem > 1e-9 → FAIL,
    // khong dung (B) cho lech diem; knownDeviations rong.
    const a = [rec(1000, "NO_TRADE", 28.24, 70.59, "CANCEL")];
    const b = [rec(1000, "WAIT", 28.24, 70.59 + PARITY_SCORE_TOLERANCE * 2, "CLOSE")];
    const c = compareParity(a, b);
    expect(c.verdict).toBe("FAIL");
    expect(c.pass).toBe(false);
    expect(c.mismatches).toHaveLength(1);
    expect(c.mismatches[0]?.kind).toBe("decision");
    expect(c.knownDeviations).toHaveLength(0);
  });

  it("FAIL khi cap quyet dinh ngoai tap (B)-3 — du diem khop + diem dong trong [70,75)", () => {
    // Replay BUY vs backtest WAIT: BUY khong thuoc {NO_TRADE, CANCEL}.
    const a = [rec(1000, "BUY", 73.24, 30, "CONFIRM")];
    const b = [rec(1000, "WAIT", 73.24, 30, "CLOSE")];
    const c1 = compareParity(a, b);
    expect(c1.verdict).toBe("FAIL");
    expect(c1.mismatches[0]?.kind).toBe("decision");
    expect(c1.knownDeviations).toHaveLength(0);
    // Replay NO_TRADE vs backtest BUY: BUY khong thuoc {WAIT, CLOSE}.
    const d = [rec(1000, "NO_TRADE", 28.24, 70.59, "CANCEL")];
    const e = [rec(1000, "BUY", 28.24, 70.59, "CONFIRM")];
    const c2 = compareParity(d, e);
    expect(c2.verdict).toBe("FAIL");
    expect(c2.knownDeviations).toHaveLength(0);
  });

  it("FAIL khi diem dong ngoai [70,75) — du cap quyet dinh thuoc tap (B)-3", () => {
    const cases: Array<[number, number]> = [
      [50, 60], // max 60 < 70
      [28.24, 75], // max 75 — bien tren loai ([70,75) khong gom 75)
      [80, 30], // max 80 >= 75
    ];
    for (const [buy, sell] of cases) {
      const a = [rec(1000, "NO_TRADE", buy, sell, "CANCEL")];
      const b = [rec(1000, "WAIT", buy, sell, "CLOSE")];
      const c = compareParity(a, b);
      expect(c.verdict).toBe("FAIL");
      expect(c.mismatches).toHaveLength(1);
      expect(c.mismatches[0]?.kind).toBe("decision");
      expect(c.knownDeviations).toHaveLength(0);
    }
    // Bien duoi 70 thuoc vung — pass (B).
    const a = [rec(1000, "CANCEL", 70, 30, "CANCEL")];
    const b = [rec(1000, "CLOSE", 70, 30, "CLOSE")];
    const c = compareParity(a, b);
    expect(c.verdict).toBe("PASS");
    expect(c.knownDeviations).toHaveLength(1);
  });

  it("fail khi khong co nen dong nao duoc so (compared = 0) — khong pass vacuous", () => {
    const c = compareParity([], []);
    expect(c.verdict).toBe("FAIL");
    expect(c.stats.compared).toBe(0);
  });

  it("thong ke nonInsufficient + confirmed dung", () => {
    const a = [
      rec(1000, "INSUFFICIENT_DATA", 0, 0, "CLOSE"),
      rec(2000, "WAIT", 50, 40, "CLOSE"),
      rec(3000, "BUY", 80, 30, "CONFIRM"),
    ];
    const c = compareParity(a, a);
    expect(c.stats.nonInsufficientReplay).toBe(2);
    expect(c.stats.confirmedReplay).toBe(1);
  });
});

/** Nen M1 tong hop xac dinh (600 nen = 120 nen M5) — khong doc file. */
function syntheticM1(): Candle[] {
  const start = 1792022400000;
  const out: Candle[] = [];
  for (let i = 0; i < 600; i++) {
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

function stubOutput(_input: DecisionEvalInput, records: DecisionEventRecord[]): DecisionEvalOutput {
  return {
    decision: "WAIT",
    candidateSide: null,
    buyScore: 50,
    sellScore: 40,
    regime: "RANGE",
    reasons: ["CLOSE"],
    code: null,
    plan: null,
    records,
    emitted: [],
  };
}

describe("executeReplay (stub evaluator)", () => {
  it("1 record dong nen / nen; 4 tick/nen (tru nen dau); khong co record tick khi stub tra rong", () => {
    const m1 = syntheticM1();
    const from = m1[0]!.ts;
    const to = m1[m1.length - 1]!.ts + 60_000;
    const config = createDefaultDecisionConfig("cfg-parity-test", "Test v1.2.0", from);
    let tickCalls = 0;
    let closeCalls = 0;
    const evaluator: ReplayEvaluator = {
      evaluateTick: (input: ReplayTickInput) => {
        tickCalls += 1;
        expect(input.timeToCloseMs).toBeGreaterThanOrEqual(0);
        expect(input.nowMs).toBeLessThanOrEqual(input.candleCloseTs);
        return stubOutput(input, []);
      },
      evaluateClose: (input: DecisionEvalInput) => {
        closeCalls += 1;
        const r = rec(input.candleCloseTs, "WAIT", 50, 40, "CLOSE");
        return stubOutput(input, [r]);
      },
    };
    const result = executeReplay({
      symbol: "XAUUSD",
      entryTimeframe: 5,
      from,
      to,
      candlesM1: m1,
      config,
      scoreFn: stubScoreFn,
      evaluator,
    });
    // 600 nen M1 -> 120 nen M5 da dong.
    expect(result.closeRecords).toHaveLength(120);
    expect(result.closeTimestamps).toHaveLength(120);
    expect(result.closeTimestamps[0]).toBe(m1[0]!.ts + 300_000);
    expect(result.closeTimestamps[119]).toBe(m1[599]!.ts + 60_000);
    expect(closeCalls).toBe(120);
    // 4 tick / nen, tru nen dau (i = 0 khong co snapshot truoc).
    expect(tickCalls).toBe(4 * 119);
    // Stub tick tra rong -> decisionEvents chi co record dong nen.
    expect(result.decisionEvents).toHaveLength(120);
    expect(result.preCount).toBe(0);
    expect(result.confirmedCount).toBe(0);
    expect(result.cancelledCount).toBe(0);
  });

  it("record PRE o pha tick vao decisionEvents nhung khong vao closeRecords", () => {
    const m1 = syntheticM1();
    const from = m1[0]!.ts;
    const to = m1[m1.length - 1]!.ts + 60_000;
    const config = createDefaultDecisionConfig("cfg-parity-test", "Test v1.2.0", from);
    const evaluator: ReplayEvaluator = {
      evaluateTick: (input: ReplayTickInput) => {
        const r = rec(input.nowMs, "BUY", 80, 30, "PRE");
        return {
          ...stubOutput(input, [r]),
          decision: "BUY",
          emitted: [{ kind: "PRE", side: "BUY", code: null }],
        };
      },
      evaluateClose: (input: DecisionEvalInput) => {
        const r = rec(input.candleCloseTs, "WAIT", 50, 40, "CLOSE");
        return stubOutput(input, [r]);
      },
    };
    const result = executeReplay({
      symbol: "XAUUSD",
      entryTimeframe: 5,
      from,
      to,
      candlesM1: m1,
      config,
      scoreFn: stubScoreFn,
      evaluator,
    });
    expect(result.closeRecords).toHaveLength(120);
    // 4 PRE / nen (tru nen dau) + 120 record dong nen.
    expect(result.decisionEvents).toHaveLength(120 + 4 * 119);
    expect(result.preCount).toBe(4 * 119);
    // So khop chi dung closeRecords -> van pass (cung WAIT).
    const c = compareParity(result.closeRecords, result.closeRecords);
    expect(c.verdict).toBe("PASS");
  });

  it("throw khi khoang chay rong / khong co nen M1", () => {
    const m1 = syntheticM1();
    const config = createDefaultDecisionConfig("cfg-parity-test", "Test v1.2.0", m1[0]!.ts);
    const evaluator: ReplayEvaluator = {
      evaluateTick: (input) => stubOutput(input, []),
      evaluateClose: (input) => stubOutput(input, []),
    };
    expect(() =>
      executeReplay({
        symbol: "XAUUSD",
        entryTimeframe: 5,
        from: m1[0]!.ts + 60_000,
        to: m1[0]!.ts,
        candlesM1: m1,
        config,
        scoreFn: stubScoreFn,
        evaluator,
      }),
    ).toThrow();
  });
});
