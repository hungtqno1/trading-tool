import { describe, expect, it } from "vitest";
import { DEFAULT_RISK_POLICY_PAPER } from "@goldpulse/risk";
import {
  checkRiskAccountLimits,
  RISK_SOURCE_MANUAL_WARNING,
  RISK_SOURCE_MT5_WARNING,
  RISK_SOURCE_NONE_WARNING,
  type RiskAccountCheckInput,
} from "./risk-account.js";

function baseInput(overrides: Partial<RiskAccountCheckInput> = {}): RiskAccountCheckInput {
  return {
    source: "paper",
    equity: 10_000,
    peakEquity: 10_000,
    dailyLossUsd: 0,
    dayStartEquity: 10_000,
    openPositions: [],
    policy: DEFAULT_RISK_POLICY_PAPER,
    ...overrides,
  };
}

const XAU_POS = {
  entry: 3650,
  stopLoss: 3645,
  size: 0.1,
  tickSize: 0.01,
  tickValue: 1,
};

describe("checkRiskAccountLimits — khong bi chan", () => {
  it("paper, chua cham gioi han nao -> khong chan, so lieu 0", () => {
    const r = checkRiskAccountLimits(baseInput());
    expect(r.blocked).toBe(false);
    expect(r.code).toBeNull();
    expect(r.openRiskPct).toBe(0);
    expect(r.drawdownPct).toBe(0);
    expect(r.dailyLossPctUsed).toBe(0);
    expect(r.effectiveSource).toBe("paper");
    expect(r.warning).toBeNull();
  });

  it("1 vi the mo rui ro 50 USD / 10.000 = 0,5% < 2% -> khong chan", () => {
    const r = checkRiskAccountLimits(baseInput({ openPositions: [XAU_POS] }));
    expect(r.blocked).toBe(false);
    expect(r.openRiskPct).toBeCloseTo(0.005, 10);
  });
});

describe("checkRiskAccountLimits — TC-34b / TC-27 (chan)", () => {
  it("TC-34b: paper, lo ngay dat 2% (200 USD) -> NO TRADE RISK_DAILY_LOSS", () => {
    const r = checkRiskAccountLimits(baseInput({ dailyLossUsd: 200 }));
    expect(r.blocked).toBe(true);
    expect(r.code).toBe("RISK_DAILY_LOSS");
    expect(r.dailyLossPctUsed).toBe(1);
  });

  it("lo ngay 199 USD (< 2%) -> chua chan", () => {
    const r = checkRiskAccountLimits(baseInput({ dailyLossUsd: 199 }));
    expect(r.blocked).toBe(false);
    expect(r.dailyLossPctUsed).toBeCloseTo(0.995, 10);
  });

  it("TC-27: drawdown 10% tu dinh (10.000 -> 9.000) -> RISK_DRAWDOWN", () => {
    const r = checkRiskAccountLimits(baseInput({ equity: 9_000, peakEquity: 10_000 }));
    expect(r.blocked).toBe(true);
    expect(r.code).toBe("RISK_DRAWDOWN");
    expect(r.drawdownPct).toBeCloseTo(0.1, 10);
  });

  it("tong rui ro mo dat 2% (2 vi the x 100 USD) -> RISK_OPEN_EXPOSURE", () => {
    const big = { ...XAU_POS, size: 0.2 };
    const r = checkRiskAccountLimits(baseInput({ openPositions: [big, big] }));
    expect(r.openRiskPct).toBeCloseTo(0.02, 10);
    expect(r.blocked).toBe(true);
    expect(r.code).toBe("RISK_OPEN_EXPOSURE");
  });

  it("da mo 3 vi the (toi da) -> RISK_MAX_POSITIONS", () => {
    const r = checkRiskAccountLimits(baseInput({ openPositions: [XAU_POS, XAU_POS, XAU_POS] }));
    expect(r.blocked).toBe(true);
    expect(r.code).toBe("RISK_MAX_POSITIONS");
  });
});

describe("checkRiskAccountLimits — nguon (TC-34a, D-59 lien quan)", () => {
  it("TC-34a: source none -> khong chan, canh bao R5 nguyen van", () => {
    const r = checkRiskAccountLimits(baseInput({ source: "none", dailyLossUsd: 500 }));
    expect(r.blocked).toBe(false);
    expect(r.code).toBeNull();
    expect(r.warning).toBe(RISK_SOURCE_NONE_WARNING);
  });

  it("source manual -> khong chan khi chua vuot, canh bao 'so lieu tu khai'", () => {
    const r = checkRiskAccountLimits(baseInput({ source: "manual" }));
    expect(r.blocked).toBe(false);
    expect(r.warning).toBe(RISK_SOURCE_MANUAL_WARNING);
  });

  it("source mt5 o v1.x -> coi nhu none + canh bao MT5", () => {
    const r = checkRiskAccountLimits(baseInput({ source: "mt5", dailyLossUsd: 500 }));
    expect(r.effectiveSource).toBe("none");
    expect(r.blocked).toBe(false);
    expect(r.warning).toBe(RISK_SOURCE_MT5_WARNING);
  });

  it("vi the manual chua ghi SL -> khong tinh vao tong + canh bao tinh thieu", () => {
    const r = checkRiskAccountLimits(
      baseInput({
        source: "manual",
        openPositions: [{ ...XAU_POS, stopLoss: null }],
      }),
    );
    expect(r.openRiskPct).toBe(0);
    expect(r.hasOpenPositionWithoutSl).toBe(true);
    expect(r.warning).toContain("chưa ghi SL");
    expect(r.blocked).toBe(false);
  });
});

describe("checkRiskAccountLimits — policy cu (thieu 2 field moi)", () => {
  it("policy khong co maxTotalOpenRiskPct/maxDrawdownPct -> dung mac dinh 0,02/0,10", () => {
    const { maxTotalOpenRiskPct: _a, maxDrawdownPct: _b, ...old } = DEFAULT_RISK_POLICY_PAPER;
    const r = checkRiskAccountLimits(baseInput({ policy: old, equity: 9_000 }));
    expect(r.blocked).toBe(true);
    expect(r.code).toBe("RISK_DRAWDOWN");
  });
});
