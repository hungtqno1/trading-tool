import { describe, expect, it } from "vitest";
import { buildTradePlan, SPREAD_MISSING_NOTE, type TradePlanInput } from "./trade-plan.js";
import { isValidTradePlan } from "./types.js";

const XAU_SPEC = {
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
  source: "broker" as const,
  verifiedByUser: true,
  fetchedAt: Date.now(),
};

function baseInput(overrides: Partial<TradePlanInput> = {}): TradePlanInput {
  return {
    decisionId: "dec-1",
    side: "BUY",
    entry: 3650,
    atr14: 10,
    invalidation: 3640,
    nearestTarget: 3670,
    expiryTs: 1_700_000_000_000,
    spread: 0.3,
    slippage: 0,
    spec: XAU_SPEC,
    equity: 10_000,
    riskPct: 0.005,
    strategyVersion: "v1.2.0",
    ...overrides,
  };
}

describe("buildTradePlan — D-63 SL/TP", () => {
  it("BUY co vung: SL = invalidation - 0,5xATR; TP1 = khang cu; TP2 = entry + 2x(TP1-entry)", () => {
    const plan = buildTradePlan(baseInput());
    expect(plan).not.toBeNull();
    expect(plan?.sl).toBe(3635);
    expect(plan?.tp1).toBe(3670);
    expect(plan?.tp2).toBe(3690);
    expect(plan?.tp3).toBe(3710); // TPO-01: entry + 3x(TP1-entry) = 3650 + 60
    expect(plan?.assumptions.method).toBe("zone");
    expect(plan?.invalidation).toBe(3640);
    expect(plan?.entry).toBe(3650);
    expect(isValidTradePlan(plan)).toBe(true);
  });

  it("SELL doi xung: SL = invalidation + 0,5xATR; TP1 phia duoi; TP2 = entry - 2x(entry-TP1)", () => {
    const plan = buildTradePlan(
      baseInput({ side: "SELL", invalidation: 3660, nearestTarget: 3630 }),
    );
    expect(plan?.sl).toBe(3665);
    expect(plan?.tp1).toBe(3630);
    expect(plan?.tp2).toBe(3610);
    expect(plan?.tp3).toBe(3590); // TPO-01: entry - 3x(entry-TP1) = 3650 - 60
    expect(plan?.assumptions.method).toBe("zone");
  });

  it("khong co vung: SL fallback entry - 1,5xATR, method atr-fallback", () => {
    const plan = buildTradePlan(baseInput({ invalidation: null }));
    expect(plan?.sl).toBe(3635);
    expect(plan?.assumptions.method).toBe("atr-fallback");
  });

  it("khong co khang cu phia tren: TP1 fallback entry + 2,0xATR; TP2 theo TP1", () => {
    const plan = buildTradePlan(baseInput({ nearestTarget: null }));
    expect(plan?.tp1).toBe(3670);
    expect(plan?.tp2).toBe(3690);
    // TPO-01: TP1 fallback = entry + 2xATR -> TP3 = entry + 6xATR.
    expect(plan?.tp3).toBe(3710);
    expect(plan?.assumptions.method).toBe("zone");
  });

  it("TPO-01: R:R khong doi khi them TP3 (van theo TP1)", () => {
    const plan = buildTradePlan(baseInput());
    expect(plan?.rr).toBeCloseTo(19.7 / 15.3, 10);
    expect(plan?.tp3).toBe(3710);
  });

  it("atr14 null -> khong lap duoc plan (tra null)", () => {
    expect(buildTradePlan(baseInput({ atr14: null }))).toBeNull();
  });
});

describe("buildTradePlan — R:R sau chi phi (D-62: writer luon tinh R:R that)", () => {
  it("spread 0,3 + slippage 0: R:R = (20 - 0,3) / (15 + 0,3)", () => {
    const plan = buildTradePlan(baseInput());
    expect(plan?.rr).toBeCloseTo(19.7 / 15.3, 10);
  });

  it("spread null (D-21): R:R khong cong spread + spreadNote nguyen van", () => {
    const plan = buildTradePlan(baseInput({ spread: null }));
    expect(plan?.rr).toBeCloseTo(20 / 15, 10);
    expect(plan?.assumptions.spreadNote).toBe(SPREAD_MISSING_NOTE);
    expect(plan?.assumptions.spreadUsd).toBeNull();
  });

  it("spread co gia tri: spreadUsd = spread x contractSize", () => {
    const plan = buildTradePlan(baseInput({ spread: 0.3 }));
    expect(plan?.assumptions.spreadUsd).toBe(30);
    expect(plan?.assumptions.spreadNote).toBeNull();
  });

  it("R:R < 1,5 van hien that o PRE (D-62) — writer khong chan", () => {
    const plan = buildTradePlan(baseInput({ nearestTarget: 3655 }));
    expect(plan?.rr).toBeCloseTo(4.7 / 15.3, 10);
    expect(plan?.rr).toBeLessThan(1.5);
  });
});

describe("buildTradePlan — size (TC-31, TC-20, D-20)", () => {
  it("TC-31 (SL cach 15): von 10.000, risk 0,5% = 50 USD, RiskPer1Lot 1.500 -> 0,03 lot", () => {
    // entry 3650, SL 3635 (cach 15) -> RiskPer1Lot = (15/0,01) x 1 = 1.500;
    // 50 / 1500 = 0,0333 -> lam tron xuong theo step 0,01 -> 0,03.
    const plan = buildTradePlan(baseInput());
    expect(plan?.riskAmount).toBe(50);
    expect(plan?.size).toBe(0.03);
  });

  it("TC-31 (ban goc): SL cach 5,00 USD -> 0,10 lot", () => {
    // invalidation 3650, atr14 10 -> SL = 3650 - 0,5x10 = 3645 (cach entry 5);
    // RiskPer1Lot = (5/0,01) x 1 = 500; 50 / 500 = 0,10.
    const plan = buildTradePlan(baseInput({ invalidation: 3650, nearestTarget: 3660 }));
    expect(plan?.sl).toBe(3645);
    expect(plan?.riskAmount).toBe(50);
    expect(plan?.size).toBe(0.1);
  });

  it("TC-20: spec khac (tick value 5, contract 5000 — XAG) -> size tinh theo spec do", () => {
    const xagSpec = {
      ...XAU_SPEC,
      symbol: "XAGUSD",
      brokerSymbol: "XAGUSD",
      tickValue: 5,
      contractSize: 5000,
    };
    // SL cach 15 gia, tick 0,01 -> RiskPer1Lot = 1500 x 5 = 7.500; 50 / 7500 = 0,0066 -> lam tron xuong 0,00 < min 0,01 -> SIZE_REJECTED.
    const plan = buildTradePlan(baseInput({ spec: xagSpec }));
    expect(plan?.size).toBeNull();
    expect(plan?.sizeMissingReason).toBe("SIZE_REJECTED");
    expect(plan?.riskAmount).toBe(50);
  });

  it("SPEC_MISSING (D-20): van co Entry/SL/TP/R:R; size + riskAmount null", () => {
    const plan = buildTradePlan(baseInput({ spec: null }));
    expect(plan).not.toBeNull();
    expect(plan?.entry).toBe(3650);
    expect(plan?.sl).toBe(3635);
    expect(plan?.tp1).toBe(3670);
    expect(plan?.rr).toBeGreaterThan(0);
    expect(plan?.size).toBeNull();
    expect(plan?.riskAmount).toBeNull();
    expect(plan?.sizeMissingReason).toBe("SPEC_MISSING");
    expect(isValidTradePlan(plan)).toBe(true);
  });

  it("SIZE_REJECTED: von nho, risk khong du min lot -> size null, riskAmount van hien (ngan sach du kien)", () => {
    const plan = buildTradePlan(baseInput({ equity: 100 }));
    expect(plan?.riskAmount).toBe(0.5);
    expect(plan?.size).toBeNull();
    expect(plan?.sizeMissingReason).toBe("SIZE_REJECTED");
  });

  it("expiry + strategyVersion duoc giu nguyen; id = plan-<decisionId>", () => {
    const plan = buildTradePlan(baseInput());
    expect(plan?.id).toBe("plan-dec-1");
    expect(plan?.expiryTs).toBe(1_700_000_000_000);
    expect(plan?.strategyVersion).toBe("v1.2.0");
  });
});
