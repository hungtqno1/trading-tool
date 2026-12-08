import { describe, expect, it } from "vitest";
import { decisionEventId, type Candle, type ContractSpec } from "@goldpulse/core";
import { metricsToJson } from "./report-store.js";
import { executeDecisionBacktest, type DecisionBacktestConfig } from "./decision-runner.js";
import {
  createDefaultDecisionConfig,
  type DecisionEvalInput,
  type DecisionEvalOutput,
  type DecisionScoreOutput,
  type DecisionTradePlan,
} from "./scoring.js";

/**
 * Fixture tong hop xac dinh: 640 nen M15 (= 9.600 nen M1) bat dau tai
 * moc can epoch 15 phut, gia dao dong quanh 2000. Du 600 nen warm-up
 * de chia 3 doan (usable 40 nen: train 600-623 / val 624-631 / OOS 632-639).
 */
const START_TS = Math.floor(1_700_000_000_000 / 900_000) * 900_000;
const BAR_MS = 15 * 60_000;
const BAR_COUNT = 640;

function baseClose(j: number): number {
  return 2000 + 5 * Math.sin(j / 20);
}

function m1FromM15Closes(
  closes: readonly number[],
  wideBars: Readonly<Map<number, { high: number; low: number }>> = new Map(),
): Candle[] {
  const out: Candle[] = [];
  for (let j = 0; j < closes.length; j++) {
    const closeJ = closes[j] as number;
    const prevClose = j === 0 ? closeJ : (closes[j - 1] as number);
    const wide = wideBars.get(j);
    for (let k = 0; k < 15; k++) {
      const c = prevClose + ((closeJ - prevClose) * (k + 1)) / 15;
      const o = k === 0 ? prevClose : prevClose + ((closeJ - prevClose) * k) / 15;
      const h = Math.max(o, c) + 0.2;
      const l = Math.min(o, c) - 0.2;
      out.push({
        ts: START_TS + (j * 15 + k) * 60_000,
        o,
        h: wide !== undefined ? Math.max(h, wide.high) : h,
        l: wide !== undefined ? Math.min(l, wide.low) : l,
        c,
        v: 10,
        closed: true,
      });
    }
  }
  return out;
}

function closesWith(overrides: Readonly<Record<number, number>>): number[] {
  const closes: number[] = [];
  for (let j = 0; j < BAR_COUNT; j++) closes.push(baseClose(j));
  for (const [j, v] of Object.entries(overrides)) closes[Number(j)] = v;
  return closes;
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

function fixedScores(): DecisionScoreOutput {
  const breakdown = { trend: 80, momentum: 80, volume: 80, structure: 80, volatility: 80, mtf: 80 };
  return {
    buyScore: 80,
    sellScore: 30,
    breakdownBuy: breakdown,
    breakdownSell: breakdown,
    applicableGroups: ["trend", "momentum", "volume", "structure", "volatility", "mtf"],
    insufficientData: false,
    insufficientReason: null,
    structureBuy: { s1: true, s2: true, s3: true },
    structureSell: { s1: false, s2: false, s3: false },
    spreadFactor: 1,
  };
}

function makePlan(
  closeTs: number,
  price: number,
  side: "BUY" | "SELL",
  size: number | null,
  sizeMissingReason: "SPEC_MISSING" | "SIZE_REJECTED" | null,
): DecisionTradePlan {
  const dir = side === "BUY" ? 1 : -1;
  return {
    id: `plan-${closeTs}`,
    decisionId: decisionEventId("XAUUSD", "M15", closeTs, "CONFIRM"),
    side,
    entry: price,
    sl: price - dir * 10,
    tp1: price + dir * 20,
    tp2: price + dir * 40,
    tp3: price + dir * 60,
    rr: 2,
    riskAmount: 50,
    size,
    sizeMissingReason,
    invalidation: price - dir * 10,
    expiryTs: closeTs + BAR_MS,
    assumptions: {
      spreadUsd: null,
      slippageUsd: 0,
      feeUsd: 0,
      method: "zone",
      spreadNote: "không cộng spread (không có dữ liệu spread)",
    },
    strategyVersion: "v1.2.0",
  };
}

interface StubOpts {
  /** closeTs -> { size, sizeMissingReason } : CONFIRM o nen do. */
  confirmAt?: Readonly<
    Map<number, { size: number | null; reason: "SPEC_MISSING" | "SIZE_REJECTED" | null }>
  >;
  /** closeTs : CANCEL o nen do (TC-28). */
  cancelAt?: Readonly<Set<number>>;
  side?: "BUY" | "SELL";
}

/** Stub DecisionEvaluator: tra quyet dinh dung san theo closeTs. */
function makeEvaluator(opts: StubOpts = {}) {
  const side = opts.side ?? "BUY";
  return (input: DecisionEvalInput): DecisionEvalOutput => {
    const closeTs = input.candleCloseTs;
    const confirm = opts.confirmAt?.get(closeTs);
    const cancel = opts.cancelAt?.has(closeTs) ?? false;
    const closeRecord = {
      id: decisionEventId("XAUUSD", "M15", closeTs, "CLOSE"),
      symbol: "XAUUSD",
      timeframe: "M15",
      ts: closeTs,
      decision: "WAIT",
      buyScore: 50,
      sellScore: 40,
      regime: "RANGE",
      reasons: ["CLOSE"],
      strategyVersion: "v1.2.0",
      dataSnapshotId: null,
    };
    if (confirm !== undefined) {
      const plan = makePlan(closeTs, input.price, side, confirm.size, confirm.reason);
      return {
        decision: side,
        candidateSide: side,
        buyScore: 80,
        sellScore: 30,
        regime: "RANGE",
        reasons: ["CONFIRM"],
        code: null,
        plan,
        records: [
          closeRecord,
          {
            id: decisionEventId("XAUUSD", "M15", closeTs, "CONFIRM"),
            symbol: "XAUUSD",
            timeframe: "M15",
            ts: closeTs,
            decision: side,
            buyScore: 80,
            sellScore: 30,
            regime: "RANGE",
            reasons: ["CONFIRM"],
            strategyVersion: "v1.2.0",
            dataSnapshotId: null,
          },
        ],
        emitted: [{ kind: "CONFIRM", side, code: null }],
      };
    }
    if (cancel) {
      return {
        decision: "WAIT",
        candidateSide: null,
        buyScore: 50,
        sellScore: 40,
        regime: "RANGE",
        reasons: ["CANCEL", "SCORE_DROP"],
        code: "SCORE_DROP",
        plan: null,
        records: [
          closeRecord,
          {
            id: decisionEventId("XAUUSD", "M15", closeTs, "CANCEL"),
            symbol: "XAUUSD",
            timeframe: "M15",
            ts: closeTs,
            decision: "WAIT",
            buyScore: 50,
            sellScore: 40,
            regime: "RANGE",
            reasons: ["CANCEL", "SCORE_DROP"],
            strategyVersion: "v1.2.0",
            dataSnapshotId: null,
          },
        ],
        emitted: [{ kind: "CANCEL", side, code: "SCORE_DROP" }],
      };
    }
    return {
      decision: "WAIT",
      candidateSide: null,
      buyScore: 50,
      sellScore: 40,
      regime: "RANGE",
      reasons: ["CLOSE"],
      code: null,
      plan: null,
      records: [closeRecord],
      emitted: [],
    };
  };
}

function closeTsOf(barIndex: number): number {
  return START_TS + barIndex * BAR_MS + BAR_MS;
}

function runConfig(
  m1: Candle[],
  evaluator: (input: DecisionEvalInput) => DecisionEvalOutput,
  extra: Partial<DecisionBacktestConfig> = {},
): DecisionBacktestConfig {
  return {
    symbol: "XAUUSD",
    entryTimeframe: 15,
    from: START_TS,
    to: START_TS + BAR_COUNT * BAR_MS,
    candlesM1: m1,
    config: createDefaultDecisionConfig("cfg-test", "Test v1.2.0", START_TS),
    scoreFn: () => fixedScores(),
    evaluator,
    spec: XAU_SPEC,
    ...extra,
  };
}

describe("executeDecisionBacktest — TC-24 determinism + D-63", () => {
  it("cung fixture + cung config -> ket qua bit-identical (trades, metrics_json, events, fingerprint)", () => {
    // Moi vi the thoat SL ngay sau khi mo (roi o nen 102/302/502) de
    // confirm tiep theo mo duoc lenh moi (1 vi the tai 1 thoi diem).
    const m1 = m1FromM15Closes(closesWith({ 102: 1970, 302: 1970, 502: 1970 }));
    const confirmAt = new Map([
      [closeTsOf(100), { size: 0.1, reason: null }],
      [closeTsOf(300), { size: 0.1, reason: null }],
      [closeTsOf(500), { size: 0.1, reason: null }],
    ]);
    const cfg = runConfig(m1, makeEvaluator({ confirmAt }));
    const r1 = executeDecisionBacktest(cfg);
    const r2 = executeDecisionBacktest(cfg);
    expect(r1.trades).toEqual(r2.trades);
    expect(metricsToJson(r1.metrics)).toBe(metricsToJson(r2.metrics));
    expect(r1.decisionEvents).toEqual(r2.decisionEvents);
    expect(r1.dataFingerprint).toBe(r2.dataFingerprint);
    expect(r1.configFingerprint).toBe(r2.configFingerprint);
    expect(r1.trades).toHaveLength(3);
    // D-63: moi trade co day du truong plan + size theo rui ro.
    for (const t of r1.trades) {
      expect(t.decisionId).toContain("CONFIRM");
      expect(t.planId).not.toBeNull();
      expect(t.size).toBe(0.1);
      expect(t.stopLoss).toBeDefined();
      expect(t.takeProfit).toBeDefined();
      expect(t.pnlMoney).not.toBeNull();
      expect(t.pnlR).not.toBeNull();
      expect(t.costs).toEqual({ spread: 0, slippage: 0, fee: 0 });
    }
    expect(r1.confirmedCount).toBe(3);
    expect(r1.strategyVersion).toBe("v1.2.0");
    expect(r1.assumptionLines).toContain(
      "Backtest đánh giá quyết định tại nến đóng; không mô phỏng PRE trong nến.",
    );
    expect(r1.assumptionLines).toContain("Không phải khuyến nghị đầu tư.");
    expect(r1.note).toBe(
      "Backtest đánh giá quyết định tại nến đóng; không mô phỏng PRE trong nến.",
    );
  });

  it("TC-21: CONFIRM mo lenh o gia MO nen sau (khong khop nguoc tai gia dong nen xac nhan)", () => {
    const m1 = m1FromM15Closes(closesWith({}));
    const confirmAt = new Map([[closeTsOf(100), { size: 0.1, reason: null }]]);
    const r = executeDecisionBacktest(runConfig(m1, makeEvaluator({ confirmAt })));
    expect(r.trades).toHaveLength(1);
    const trade = r.trades[0] as NonNullable<(typeof r.trades)[number]>;
    // Nen sau nen 100 la nen 101: entryTs = moc mo nen 101.
    expect(trade.entryTs).toBe(START_TS + 101 * BAR_MS);
    // Gia mo nen 101 = gia dong nen 100 (noi suy tuyen tinh cua fixture).
    expect(trade.entryPrice).toBeCloseTo(baseClose(100), 6);
    expect(trade.exitReason).toBe("END"); // dao dong ±5, khong cham SL/TP.
  });

  it("1 vi the tai 1 thoi diem: 2 CONFIRM lien tiep chi mo 1 lenh", () => {
    const m1 = m1FromM15Closes(closesWith({}));
    const confirmAt = new Map([
      [closeTsOf(100), { size: 0.1, reason: null }],
      [closeTsOf(101), { size: 0.1, reason: null }],
    ]);
    const r = executeDecisionBacktest(runConfig(m1, makeEvaluator({ confirmAt })));
    expect(r.confirmedCount).toBe(2);
    expect(r.trades).toHaveLength(1);
  });

  it("CONFIRM o nen cuoi -> unfilled (khong bia gia khop)", () => {
    const m1 = m1FromM15Closes(closesWith({}));
    const confirmAt = new Map([[closeTsOf(639), { size: 0.1, reason: null }]]);
    const r = executeDecisionBacktest(runConfig(m1, makeEvaluator({ confirmAt })));
    expect(r.unfilledCount).toBe(1);
    expect(r.trades).toHaveLength(0);
  });
});

describe("executeDecisionBacktest — TC-22 thoat theo nen", () => {
  it("SL: gia roi xuong duoi SL -> thoat SL, exitPrice = muc SL", () => {
    // Confirm o nen 610, mo o nen 611, nen 612 roi ve 1970 (duoi SL).
    const m1 = m1FromM15Closes(closesWith({ 612: 1970 }));
    const confirmAt = new Map([[closeTsOf(610), { size: 0.1, reason: null }]]);
    const r = executeDecisionBacktest(runConfig(m1, makeEvaluator({ confirmAt })));
    expect(r.trades).toHaveLength(1);
    const trade = r.trades[0] as NonNullable<(typeof r.trades)[number]>;
    expect(trade.exitReason).toBe("SL");
    expect(trade.exitTs).toBe(closeTsOf(612));
    expect(trade.ambiguous).toBe(false);
    expect(trade.exitPrice).toBeCloseTo(trade.stopLoss as number, 9);
    expect(trade.pnl).toBeLessThan(0);
  });

  it("TP: gia len tren TP1 -> thoat TP, pnlMoney = gross - fee (fee 5 USD)", () => {
    // Confirm o nen 610 (gia ~1996,7), nen 612 len 2025 (tren TP1 ~2016,7).
    const m1 = m1FromM15Closes(closesWith({ 612: 2025 }));
    const confirmAt = new Map([[closeTsOf(610), { size: 0.1, reason: null }]]);
    const r = executeDecisionBacktest(
      runConfig(m1, makeEvaluator({ confirmAt }), {
        costModel: { spread: null, slippage: 0, feePerTrade: 5, version: "v11.5.0" },
      }),
    );
    expect(r.trades).toHaveLength(1);
    const trade = r.trades[0] as NonNullable<(typeof r.trades)[number]>;
    expect(trade.exitReason).toBe("TP");
    // TP1 = entry + 20; entry ~ gia dong nen 610; gross = 20/0,01*1*0,1 = 200 USD.
    expect(trade.pnlMoney).toBeCloseTo(195, 6);
    expect(trade.costs).toEqual({ spread: 0, slippage: 0, fee: 5 });
    expect(trade.pnlR).toBeCloseTo(195 / 50, 9);
  });

  it("mo ho (ambiguous): 1 nen cham ca SL va TP -> thoat SL, ambiguous = true", () => {
    const m1 = m1FromM15Closes(closesWith({}), new Map([[612, { high: 2030, low: 1960 }]]));
    const confirmAt = new Map([[closeTsOf(610), { size: 0.1, reason: null }]]);
    const r = executeDecisionBacktest(runConfig(m1, makeEvaluator({ confirmAt })));
    expect(r.trades).toHaveLength(1);
    const trade = r.trades[0] as NonNullable<(typeof r.trades)[number]>;
    expect(trade.exitReason).toBe("SL");
    expect(trade.ambiguous).toBe(true);
    expect(r.ambiguousCount).toBe(1);
  });

  it("slippage 0,10: entry +0,10, exit -0,10, costs.slippage = 2 USD (0,10 lot XAUUSD)", () => {
    const m1 = m1FromM15Closes(closesWith({ 612: 2025 }));
    const confirmAt = new Map([[closeTsOf(610), { size: 0.1, reason: null }]]);
    const r = executeDecisionBacktest(
      runConfig(m1, makeEvaluator({ confirmAt }), {
        costModel: { spread: null, slippage: 0.1, feePerTrade: 0, version: "v11.5.0" },
      }),
    );
    expect(r.trades).toHaveLength(1);
    const trade = r.trades[0] as NonNullable<(typeof r.trades)[number]>;
    // costs: 2 x 0,10 x (1/0,01) x 0,1 = 2 USD.
    expect(trade.costs?.slippage).toBeCloseTo(2, 9);
    expect(trade.costs?.spread).toBe(0);
    expect(trade.costs?.fee).toBe(0);
  });
});

describe("executeDecisionBacktest — SPEC_MISSING + SIZE_REJECTED", () => {
  it("SPEC_MISSING: size null, chi so tien null, van mo phong o muc tin hieu", () => {
    const m1 = m1FromM15Closes(closesWith({}));
    const confirmAt = new Map([[closeTsOf(100), { size: null, reason: "SPEC_MISSING" as const }]]);
    const r = executeDecisionBacktest(runConfig(m1, makeEvaluator({ confirmAt }), { spec: null }));
    expect(r.trades).toHaveLength(1);
    const trade = r.trades[0] as NonNullable<(typeof r.trades)[number]>;
    expect(trade.size).toBeNull();
    expect(trade.pnlMoney).toBeNull();
    expect(trade.pnlR).toBeNull();
    expect(trade.costs).toBeNull();
    expect(trade.sizeMissingReason).toBe("SPEC_MISSING");
    expect(trade.pnl).not.toBe(0); // pnl theo 1 don vi gia van co.
    expect(r.metrics.totalPnlMoney).toBeNull();
    expect(r.assumptionLines.join(" ")).toContain("SPEC_MISSING");
  });

  it("SIZE_REJECTED: khong mo lenh, dem rieng, khong phai trade", () => {
    const m1 = m1FromM15Closes(closesWith({}));
    const confirmAt = new Map([[closeTsOf(100), { size: null, reason: "SIZE_REJECTED" as const }]]);
    const r = executeDecisionBacktest(runConfig(m1, makeEvaluator({ confirmAt })));
    expect(r.sizeRejectedCount).toBe(1);
    expect(r.trades).toHaveLength(0);
    expect(r.metrics.totalTrades).toBe(0);
  });
});

describe("executeDecisionBacktest — TC-28 CANCEL + K1 3 doan", () => {
  it("TC-28: CANCEL dem rieng, khong bao gio la trade, khong vao metrics", () => {
    const m1 = m1FromM15Closes(closesWith({}));
    const r = executeDecisionBacktest(
      runConfig(m1, makeEvaluator({ cancelAt: new Set([closeTsOf(200)]) })),
    );
    expect(r.cancelledCount).toBe(1);
    expect(r.trades).toHaveLength(0);
    expect(r.metrics.totalTrades).toBe(0);
    expect(r.decisionEvents.some((e) => e.reasons[0] === "CANCEL")).toBe(true);
    expect(r.decisionEvents).toHaveLength(BAR_COUNT + 1); // 640 CLOSE + 1 CANCEL
  });

  it("K1 3 doan: trade roi vao train / validation / OOS theo exitTs + chenh lech OOS vs in-sample", () => {
    // Confirm 605 -> mo 606 -> roi 607 (train); 625 -> mo 626 -> roi 627 (val); 633 -> mo 634 -> roi 635 (OOS).
    const m1 = m1FromM15Closes(closesWith({ 607: 1970, 627: 1970, 635: 1970 }));
    const confirmAt = new Map([
      [closeTsOf(605), { size: 0.1, reason: null }],
      [closeTsOf(625), { size: 0.1, reason: null }],
      [closeTsOf(633), { size: 0.1, reason: null }],
    ]);
    const r = executeDecisionBacktest(runConfig(m1, makeEvaluator({ confirmAt })));
    expect(r.trades).toHaveLength(3);
    expect(r.trades.every((t) => t.exitReason === "SL")).toBe(true);
    expect(r.metrics.totalTrades).toBe(3);
    expect(r.segments.train.totalTrades).toBe(1);
    expect(r.segments.validation.totalTrades).toBe(1);
    expect(r.segments.oos.totalTrades).toBe(1);
    expect(r.segments.excludedTrades).toBe(0);
    expect(Number.isFinite(r.segments.oosVsInSample.winRateDiffPp)).toBe(true);
    expect(r.splitRatios).toEqual({ train: 0.6, validation: 0.2, oos: 0.2 });
  });

  it("decisionEvents: 1 record CLOSE / nen dong (C2) + record CONFIRM rieng", () => {
    const m1 = m1FromM15Closes(closesWith({}));
    const confirmAt = new Map([[closeTsOf(100), { size: 0.1, reason: null }]]);
    const r = executeDecisionBacktest(runConfig(m1, makeEvaluator({ confirmAt })));
    expect(r.decisionEvents).toHaveLength(BAR_COUNT + 1);
    expect(r.decisionEvents.every((e) => e.symbol === "XAUUSD" && e.timeframe === "M15")).toBe(
      true,
    );
    expect(r.decisionEvents.every((e) => e.strategyVersion === "v1.2.0")).toBe(true);
  });
});

describe("executeDecisionBacktest — validation", () => {
  it("nem khi khong co nen M1 / khung khong hop le / khoang chay rong", () => {
    const m1 = m1FromM15Closes(closesWith({}));
    const evaluator = makeEvaluator({});
    expect(() => executeDecisionBacktest(runConfig([], evaluator))).toThrow(/Khong co nen M1/);
    expect(() => executeDecisionBacktest(runConfig(m1, evaluator, { entryTimeframe: 0 }))).toThrow(
      /Khung vao lenh/,
    );
    expect(() => executeDecisionBacktest(runConfig(m1, evaluator, { from: 10, to: 10 }))).toThrow(
      /Khoang chay/,
    );
  });
});
