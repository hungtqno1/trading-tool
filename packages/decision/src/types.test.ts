import { describe, expect, it } from "vitest";
import type { DataQuality } from "@goldpulse/core";
import {
  DECISIONS,
  isDecision,
  isValidDecisionSnapshot,
  isValidScoreBreakdown,
  isValidTradePlan,
  type DecisionSnapshot,
  type ScoreBreakdown,
  type TradePlan,
} from "./index.js";

function validQuality(): DataQuality {
  return {
    dataAgeMs: 1200,
    stale: false,
    hasUnpatchedGap: false,
    providerDown: false,
    spread: 0.35,
    spreadAbnormal: false,
    volumeKind: "tick",
    volumeUnusable: false,
  };
}

function validBreakdown(overrides: Partial<ScoreBreakdown> = {}): ScoreBreakdown {
  return {
    trend: 80,
    momentum: 70,
    volume: 60,
    structure: 75,
    volatility: 50,
    mtf: 65,
    ...overrides,
  };
}

function validSnapshot(overrides: Partial<DecisionSnapshot> = {}): DecisionSnapshot {
  return {
    id: "snap-1",
    symbol: "XAUUSD",
    timeframe: "H1",
    ts: 1_700_000_000_000,
    decision: "BUY",
    buyScore: 82,
    sellScore: 30,
    breakdownBuy: validBreakdown(),
    breakdownSell: validBreakdown({ trend: 20, momentum: 25 }),
    regime: "UPTREND",
    regimeConfidence: 78,
    reasonsFor: ["EMA9 > EMA50", "RSI 62"],
    reasonsAgainst: ["Spread cao"],
    invalidation: "Gia dong duoi EMA50 H1",
    strategyVersion: "v1.2.0",
    dataSnapshotId: "ms-1",
    quality: validQuality(),
    ...overrides,
  };
}

describe("Decision", () => {
  it("co dung 5 quyet dinh: BUY / SELL / WAIT / NO_TRADE / INSUFFICIENT_DATA (D-56)", () => {
    expect([...DECISIONS]).toEqual(["BUY", "SELL", "WAIT", "NO_TRADE", "INSUFFICIENT_DATA"]);
    for (const d of DECISIONS) expect(isDecision(d)).toBe(true);
    expect(isDecision("HOLD")).toBe(false);
    expect(isDecision("buy")).toBe(false);
    expect(isDecision(null)).toBe(false);
  });
});

describe("isValidScoreBreakdown", () => {
  it("du 6 nhom, moi nhom 0-100 thi hop le (D-16: khong dataQuality)", () => {
    expect(isValidScoreBreakdown(validBreakdown())).toBe(true);
    expect(isValidScoreBreakdown(validBreakdown({ trend: 0, mtf: 100 }))).toBe(true);
  });

  it("thieu nhom, vuot 0-100 hoac sai kieu thi khong hop le", () => {
    expect(isValidScoreBreakdown(validBreakdown({ trend: 101 }))).toBe(false);
    expect(isValidScoreBreakdown(validBreakdown({ momentum: -1 }))).toBe(false);
    expect(isValidScoreBreakdown(validBreakdown({ volume: Number.NaN }))).toBe(false);
    expect(isValidScoreBreakdown(validBreakdown({ structure: "75" as unknown as number }))).toBe(
      false,
    );
    const { mtf, ...missing } = validBreakdown();
    void mtf;
    expect(isValidScoreBreakdown(missing)).toBe(false);
    expect(isValidScoreBreakdown(null)).toBe(false);
  });
});

describe("isValidDecisionSnapshot", () => {
  it("snapshot du truong hop le; BUY/SELL doc lap; score khong phai xac suat thang", () => {
    const s = validSnapshot();
    expect(isValidDecisionSnapshot(s)).toBe(true);
    // BUY + SELL doc lap: ca 2 co the cao/thap cung luc, khong phai 100 - nhau.
    expect(isValidDecisionSnapshot(validSnapshot({ buyScore: 85, sellScore: 80 }))).toBe(true);
    expect(
      isValidDecisionSnapshot(validSnapshot({ regimeConfidence: null, invalidation: null })),
    ).toBe(true);
    // JSON round-trip giu nguyen cau truc (luu decision_events).
    expect(isValidDecisionSnapshot(JSON.parse(JSON.stringify(s)) as unknown)).toBe(true);
  });

  it("diem vuot 0-100 thi khong hop le", () => {
    expect(isValidDecisionSnapshot(validSnapshot({ buyScore: 101 }))).toBe(false);
    expect(isValidDecisionSnapshot(validSnapshot({ sellScore: -5 }))).toBe(false);
    expect(isValidDecisionSnapshot(validSnapshot({ regimeConfidence: 101 }))).toBe(false);
    expect(
      isValidDecisionSnapshot(validSnapshot({ breakdownBuy: validBreakdown({ trend: 120 }) })),
    ).toBe(false);
  });

  it("thieu truong bat buoc hoac sai kieu thi khong hop le", () => {
    expect(isValidDecisionSnapshot(validSnapshot({ id: "" }))).toBe(false);
    expect(
      isValidDecisionSnapshot(validSnapshot({ decision: "HOLD" as DecisionSnapshot["decision"] })),
    ).toBe(false);
    expect(
      isValidDecisionSnapshot(validSnapshot({ regime: "SIDEWAYS" as DecisionSnapshot["regime"] })),
    ).toBe(false);
    expect(isValidDecisionSnapshot(validSnapshot({ strategyVersion: "" }))).toBe(false);
    expect(isValidDecisionSnapshot(validSnapshot({ dataSnapshotId: "" }))).toBe(false);
    expect(
      isValidDecisionSnapshot(validSnapshot({ reasonsFor: ["ok", 7] as unknown as string[] })),
    ).toBe(false);
    expect(
      isValidDecisionSnapshot(
        validSnapshot({ quality: { ...validQuality(), stale: 0 } as unknown as DataQuality }),
      ),
    ).toBe(false);
    expect(isValidDecisionSnapshot(null)).toBe(false);
    expect(isValidDecisionSnapshot("snapshot")).toBe(false);
  });
});

describe("isValidTradePlan — V11-4b §5.1", () => {
  function validPlan(overrides: Partial<TradePlan> = {}): TradePlan {
    return {
      id: "tp-1",
      decisionId: "dec-1",
      side: "BUY",
      entry: 3000,
      sl: 2995,
      tp1: 3010,
      tp2: 3020,
      tp3: 3030,
      rr: 1.8,
      riskAmount: 50,
      size: 0.1,
      sizeMissingReason: null,
      invalidation: 2995,
      expiryTs: 1_700_000_360_000,
      assumptions: {
        spreadUsd: 0.35,
        slippageUsd: 0,
        feeUsd: 0,
        method: "zone",
        spreadNote: null,
      },
      strategyVersion: "v1.2.0",
      ...overrides,
    };
  }

  it("plan du truong hop le", () => {
    expect(isValidTradePlan(validPlan())).toBe(true);
    expect(isValidTradePlan(JSON.parse(JSON.stringify(validPlan())) as unknown)).toBe(true);
  });

  it("SPEC_MISSING: size + riskAmount null van hop le", () => {
    expect(
      isValidTradePlan(
        validPlan({ size: null, riskAmount: null, sizeMissingReason: "SPEC_MISSING" }),
      ),
    ).toBe(true);
  });

  it("spread null + ghi chu D-21 van hop le; fee phai = 0", () => {
    expect(
      isValidTradePlan(
        validPlan({
          assumptions: {
            spreadUsd: null,
            slippageUsd: 0,
            feeUsd: 0,
            method: "atr-fallback",
            spreadNote: "không cộng spread (không có dữ liệu spread)",
          },
        }),
      ),
    ).toBe(true);
    expect(
      isValidTradePlan(
        validPlan({
          assumptions: {
            spreadUsd: 0.35,
            slippageUsd: 0,
            feeUsd: 5 as unknown as 0,
            method: "zone",
            spreadNote: null,
          },
        }),
      ),
    ).toBe(false);
  });

  it("thieu truong hoac sai kieu thi khong hop le", () => {
    expect(isValidTradePlan(validPlan({ entry: Number.NaN }))).toBe(false);
    expect(isValidTradePlan(validPlan({ side: "HOLD" as TradePlan["side"] }))).toBe(false);
    expect(
      isValidTradePlan(
        validPlan({ sizeMissingReason: "NO_SPEC" as TradePlan["sizeMissingReason"] }),
      ),
    ).toBe(false);
    expect(isValidTradePlan(null)).toBe(false);
  });

  it("TPO TPO-01: tp3 phai la so huu han — thieu/NaN thi khong hop le", () => {
    expect(isValidTradePlan(validPlan({ tp3: undefined as unknown as number }))).toBe(false);
    expect(isValidTradePlan(validPlan({ tp3: Number.NaN }))).toBe(false);
  });
});
