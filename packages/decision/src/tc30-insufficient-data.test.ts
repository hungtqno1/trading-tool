import { describe, expect, it } from "vitest";
import { DEFAULT_V12_WEIGHTS } from "./index.js";
import { calculateScores, type ScoreCandle, type ScoreInput } from "./index.js";
import { evaluateGate, type GateInput } from "./index.js";

/**
 * TC-30 (b) — V11-4b §12.2: provider tra < 600 nen H4 -> driver dat
 * warmupReady = false -> ScoreCalculator bao INSUFFICIENT_DATA (ly do
 * "warmup") -> Decision Gate tra INSUFFICIENT_DATA, khong ra quyet dinh.
 *
 * Kiem chung o tang ScoreCalculator + Gate (driver chua co code dat
 * warmupReady theo so nen H4 thuc te — phan do thuoc DecisionService,
 * khong phai fixture nay).
 */

function candle(ts: number, o: number, h: number, l: number, c: number): ScoreCandle {
  return { ts, o, h, l, c };
}

function baseInput(overrides: Partial<ScoreInput> = {}): ScoreInput {
  const closedCandles: ScoreCandle[] = [];
  for (let i = 0; i < 10; i++) {
    closedCandles.push(
      candle(1_700_000_000_000 + i * 3_600_000, 2992 + i, 3000 + (i % 3), 2985, 2990 + i),
    );
  }
  return {
    symbol: "XAUUSD",
    entryTfMinutes: 60,
    weights: { ...DEFAULT_V12_WEIGHTS },
    close: 3000,
    low: 2999,
    closedCandles,
    warmupReady: true,
    ema50: 2990,
    ema200: 2980,
    ema21: 2995,
    ema55: 2985,
    supertrendDirection: "up",
    adx14: 30,
    diPlus: 25,
    diMinus: 15,
    rsi14: 60,
    ma9Rsi: 55,
    macdHist: 0.5,
    macdHistPrev: 0.3,
    stochK: 60,
    stochD: 55,
    atr14: 5,
    atrPercentile: 50,
    spread: null,
    volumeKind: "none",
    rvol: null,
    obvAboveEma20: null,
    mfi14: null,
    volumeZeroShare: 0,
    zonesBuy: [{ top: 2998, bottom: 2990, firstSeenTs: 1_700_000_000_000 }],
    zonesSell: [{ top: 3015, bottom: 3012, firstSeenTs: 1_700_000_000_000 }],
    pivot: { s1: 2980, s2: 2970, r1: 3020, r2: 3030 },
    setupRegime: "UPTREND",
    trendRegime: "UPTREND",
    ...overrides,
  };
}

function gateInput(overrides: Partial<GateInput> = {}): GateInput {
  return {
    buyScore: null,
    sellScore: null,
    insufficientData: true,
    insufficientReason: "warmup",
    structureBuy: null,
    structureSell: null,
    entryRegime: "UPTREND",
    setupRegime: "UPTREND",
    trendRegime: "UPTREND",
    mtfConflict: false,
    heldSide: null,
    buyMin: 75,
    sellMin: 75,
    minDiff: 15,
    params: {
      preMode: "window",
      leadTimeSec: 60,
      minReactionSec: 10,
      stabilitySec: 3,
      preStaleMs: { gold: 5000, crypto: 3000 },
      allowHighVol: false,
      blockOnConflict: true,
    },
    marketOpen: true,
    providerDown: false,
    timeSyncOk: true,
    dataStale: false,
    gapUnpatched: false,
    risk: null,
    riskEnforce: false,
    spread: null,
    atr14: 5,
    invalidation: 2990,
    ...overrides,
  };
}

describe("TC-30 (b) — provider tra < 600 nen -> INSUFFICIENT_DATA", () => {
  it("warmupReady = false -> ScoreCalculator bao insufficient, ly do warmup", () => {
    const out = calculateScores(baseInput({ warmupReady: false }));
    expect(out.insufficientData).toBe(true);
    expect(out.insufficientReason).toBe("warmup");
  });

  it("Gate tra INSUFFICIENT_DATA, khong tra diem, khong ra candidate", () => {
    const r = evaluateGate(gateInput());
    expect(r.decision).toBe("INSUFFICIENT_DATA");
    expect(r.code).toBe("INSUFFICIENT_DATA");
    expect(r.candidateSide).toBeNull();
    expect(r.buyScore).toBeNull();
    expect(r.sellScore).toBeNull();
    expect(r.reasons).toEqual(["WARMUP"]);
  });

  it("doi chung: warmupReady = true voi du nhom -> khong insufficient", () => {
    const out = calculateScores(baseInput({ warmupReady: true }));
    expect(out.insufficientData).toBe(false);
    expect(out.insufficientReason).toBeNull();
  });
});
