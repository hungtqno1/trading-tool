import { describe, expect, it } from "vitest";
import { DEFAULT_RISK_POLICY_PAPER } from "@goldpulse/risk";
import { checkRiskAccountLimits } from "./risk-account.js";
import { applyRegimeCap, evaluateGate, type GateInput } from "./decision-gate.js";

function baseInput(overrides: Partial<GateInput> = {}): GateInput {
  return {
    buyScore: 80,
    sellScore: 60,
    insufficientData: false,
    insufficientReason: null,
    structureBuy: { s1: true, s2: true, s3: true },
    structureSell: { s1: false, s2: false, s3: false },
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
    riskEnforce: true,
    spread: 0.3,
    atr14: 10,
    invalidation: 3640,
    ...overrides,
  };
}

describe("evaluateGate — cong 1-3", () => {
  it("thi truong dong -> NO_TRADE GATE_MARKET_CLOSED, diem null", () => {
    const r = evaluateGate(baseInput({ marketOpen: false }));
    expect(r.decision).toBe("NO_TRADE");
    expect(r.code).toBe("GATE_MARKET_CLOSED");
    expect(r.buyScore).toBeNull();
    expect(r.sellScore).toBeNull();
  });

  it("provider down -> NO_TRADE GATE_PROVIDER_DOWN", () => {
    const r = evaluateGate(baseInput({ providerDown: true }));
    expect(r.decision).toBe("NO_TRADE");
    expect(r.code).toBe("GATE_PROVIDER_DOWN");
  });

  it("time-sync loi -> NO_TRADE GATE_TIME_SYNC", () => {
    const r = evaluateGate(baseInput({ timeSyncOk: false }));
    expect(r.decision).toBe("NO_TRADE");
    expect(r.code).toBe("GATE_TIME_SYNC");
  });

  it("TC-16: stale nhung BUY Score cao -> NO_TRADE GATE_DATA, khong phai BUY", () => {
    const r = evaluateGate(baseInput({ dataStale: true, buyScore: 88 }));
    expect(r.decision).toBe("NO_TRADE");
    expect(r.code).toBe("GATE_DATA");
    expect(r.buyScore).toBeNull();
  });

  it("gap chua va -> NO_TRADE GATE_DATA", () => {
    const r = evaluateGate(baseInput({ gapUnpatched: true }));
    expect(r.decision).toBe("NO_TRADE");
    expect(r.code).toBe("GATE_DATA");
  });

  it("warm-up / Σw(A) < 70 -> INSUFFICIENT_DATA, diem null", () => {
    const r = evaluateGate(
      baseInput({
        insufficientData: true,
        insufficientReason: "warmup",
        buyScore: null,
        sellScore: null,
      }),
    );
    expect(r.decision).toBe("INSUFFICIENT_DATA");
    expect(r.code).toBe("INSUFFICIENT_DATA");
    expect(r.reasons).toContain("WARMUP");
  });
});

describe("evaluateGate — cong 4 (nguong + hysteresis + cap)", () => {
  it("BUY 80 / SELL 60, UPTREND -> BUY (candidate moi)", () => {
    const r = evaluateGate(baseInput());
    expect(r.decision).toBe("BUY");
    expect(r.candidateSide).toBe("BUY");
    expect(r.buyScore).toBe(80);
  });

  it("TC-18: BUY 88 nhung SELL 84 (chenh 4 < 15) -> WAIT", () => {
    // Regime RANGE de SELL khong bi chan tran (UPTREND chan SELL ve 60).
    const r = evaluateGate(baseInput({ buyScore: 88, sellScore: 84, entryRegime: "RANGE" }));
    expect(r.decision).toBe("WAIT");
    expect(r.candidateSide).toBeNull();
    expect(r.code).toBeNull();
  });

  it("TC-38: UPTREND, SELL 88 -> chan 60, khong co tin hieu SELL", () => {
    const r = evaluateGate(baseInput({ buyScore: 40, sellScore: 88, entryRegime: "UPTREND" }));
    expect(r.sellScore).toBe(60);
    expect(r.decision).toBe("WAIT");
    expect(r.reasons).toContain("REGIME_CAP");
  });

  it("TC-38 doi xung: DOWNTREND, BUY 88 -> chan 60", () => {
    const r = evaluateGate(baseInput({ buyScore: 88, sellScore: 40, entryRegime: "DOWNTREND" }));
    expect(r.buyScore).toBe(60);
    expect(r.decision).toBe("WAIT");
  });

  it("applyRegimeCap: RANGE khong chan; cap chi khi vuot 60", () => {
    expect(applyRegimeCap(50, 55, "RANGE")).toEqual({ buy: 50, sell: 55, capped: false });
    expect(applyRegimeCap(50, 55, "UPTREND")).toEqual({ buy: 50, sell: 55, capped: false });
    expect(applyRegimeCap(50, 61, "UPTREND")).toEqual({ buy: 50, sell: 60, capped: true });
  });

  it("TC-33 (hysteresis): candidate BUY dang giu, diem 74 (duoi 75) nhung >= 70 + chenh 12 -> GIU", () => {
    const r = evaluateGate(
      baseInput({ buyScore: 74, sellScore: 62, heldSide: "BUY", entryRegime: "RANGE" }),
    );
    expect(r.decision).toBe("BUY");
    expect(r.candidateSide).toBe("BUY");
  });

  it("TC-33: candidate BUY dang giu, diem rot 65 (< 70) -> mat candidate -> WAIT", () => {
    const r = evaluateGate(baseInput({ buyScore: 65, sellScore: 60, heldSide: "BUY" }));
    expect(r.decision).toBe("WAIT");
    expect(r.candidateSide).toBeNull();
  });

  it("TC-33: candidate BUY dang giu, diem 74 nhung chenh chi 8 (< 10) -> mat candidate", () => {
    // Regime RANGE de SELL khong bi chan tran (UPTREND chan SELL ve 60
    // thi chenh thanh 14, candidate van duoc giu — khong phai y test).
    const r = evaluateGate(
      baseInput({ buyScore: 74, sellScore: 66, heldSide: "BUY", entryRegime: "RANGE" }),
    );
    expect(r.decision).toBe("WAIT");
  });
});

describe("evaluateGate — cong 5-6 (regime + MTF)", () => {
  it("HIGH_VOLATILITY -> WAIT REGIME_HIGH_VOL (allowHighVol=false)", () => {
    const r = evaluateGate(baseInput({ entryRegime: "HIGH_VOLATILITY" }));
    expect(r.decision).toBe("WAIT");
    expect(r.code).toBe("REGIME_HIGH_VOL");
  });

  it("HIGH_VOLATILITY + allowHighVol=true -> van qua cong 5", () => {
    const r = evaluateGate(
      baseInput({
        entryRegime: "HIGH_VOLATILITY",
        params: { ...baseInput().params, allowHighVol: true },
      }),
    );
    expect(r.decision).toBe("BUY");
  });

  it("UNCERTAIN -> WAIT REGIME_UNCERTAIN", () => {
    const r = evaluateGate(baseInput({ entryRegime: "UNCERTAIN" }));
    expect(r.decision).toBe("WAIT");
    expect(r.code).toBe("REGIME_UNCERTAIN");
  });

  it("RANGE + S1 cua phia BUY dung -> qua; S1 sai -> WAIT REGIME_RANGE", () => {
    const ok = evaluateGate(
      baseInput({ entryRegime: "RANGE", structureBuy: { s1: true, s2: false, s3: false } }),
    );
    expect(ok.decision).toBe("BUY");
    const no = evaluateGate(
      baseInput({ entryRegime: "RANGE", structureBuy: { s1: false, s2: true, s3: true } }),
    );
    expect(no.decision).toBe("WAIT");
    expect(no.code).toBe("REGIME_RANGE");
  });

  it("TC-17 v1.2: MTF conflict -> WAIT MTF_CONFLICT (khong thong bao)", () => {
    const r = evaluateGate(
      baseInput({ mtfConflict: true, setupRegime: "DOWNTREND", trendRegime: "UPTREND" }),
    );
    expect(r.decision).toBe("WAIT");
    expect(r.code).toBe("MTF_CONFLICT");
    expect(r.reasons).toContain("MTF_CONFLICT");
  });

  it("MTF conflict nhung blockOnConflict=false -> chi tru diem (qua cong 6)", () => {
    const r = evaluateGate(
      baseInput({
        mtfConflict: true,
        params: { ...baseInput().params, blockOnConflict: false },
      }),
    );
    expect(r.decision).toBe("BUY");
  });
});

describe("evaluateGate — cong 7-9 (rui ro + spread + invalidation)", () => {
  it("TC-34b: riskEnforce + daily loss 2% -> NO_TRADE RISK_DAILY_LOSS", () => {
    const risk = checkRiskAccountLimits({
      source: "paper",
      equity: 10_000,
      peakEquity: 10_000,
      dailyLossUsd: 200,
      dayStartEquity: 10_000,
      openPositions: [],
      policy: DEFAULT_RISK_POLICY_PAPER,
    });
    const r = evaluateGate(baseInput({ risk, riskEnforce: true }));
    expect(r.decision).toBe("NO_TRADE");
    expect(r.code).toBe("RISK_DAILY_LOSS");
  });

  it("Free (riskEnforce=false): vuot gioi han van KHONG bi Gate chan", () => {
    const risk = checkRiskAccountLimits({
      source: "paper",
      equity: 10_000,
      peakEquity: 10_000,
      dailyLossUsd: 200,
      dayStartEquity: 10_000,
      openPositions: [],
      policy: DEFAULT_RISK_POLICY_PAPER,
    });
    expect(risk.blocked).toBe(true);
    const r = evaluateGate(baseInput({ risk, riskEnforce: false }));
    expect(r.decision).toBe("BUY");
  });

  it("D-61: spread/ATR = 0,2 (> 0,15) -> NO_TRADE GATE_DATA", () => {
    const r = evaluateGate(baseInput({ spread: 2, atr14: 10 }));
    expect(r.decision).toBe("NO_TRADE");
    expect(r.code).toBe("GATE_DATA");
    expect(r.reasons).toContain("SPREAD_TOO_WIDE");
  });

  it("D-61: spread/ATR = 0,15 (bang nguong) -> qua", () => {
    const r = evaluateGate(baseInput({ spread: 1.5, atr14: 10 }));
    expect(r.decision).toBe("BUY");
  });

  it("D-61: spread null -> bo qua gate + spreadSkipped=true", () => {
    const r = evaluateGate(baseInput({ spread: null }));
    expect(r.decision).toBe("BUY");
    expect(r.spreadSkipped).toBe(true);
  });

  it("khong co invalidation + khong co ATR -> NO_TRADE GATE_DATA (NO_INVALIDATION)", () => {
    const r = evaluateGate(baseInput({ invalidation: null, atr14: null }));
    expect(r.decision).toBe("NO_TRADE");
    expect(r.code).toBe("GATE_DATA");
    expect(r.reasons).toContain("NO_INVALIDATION");
  });

  it("khong co invalidation nhung co ATR (fallback) -> qua cong 9", () => {
    const r = evaluateGate(baseInput({ invalidation: null, atr14: 10 }));
    expect(r.decision).toBe("BUY");
  });
});
