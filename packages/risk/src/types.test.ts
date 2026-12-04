import { describe, expect, it } from "vitest";
import {
  DEFAULT_RISK_POLICY_LIVE,
  DEFAULT_RISK_POLICY_PAPER,
  validateRiskPolicy,
  type RiskPolicy,
} from "./types.js";

function validPolicy(overrides: Partial<RiskPolicy> = {}): RiskPolicy {
  return { ...DEFAULT_RISK_POLICY_PAPER, ...overrides };
}

describe("DEFAULT_RISK_POLICY_PAPER / LIVE", () => {
  it("Paper và Live mặc định giống nhau trừ mode + riskPct (D-2: paper 0,5%, live 1%)", () => {
    const { mode: _paperMode, riskPct: _paperRisk, ...paperRest } = DEFAULT_RISK_POLICY_PAPER;
    const { mode: _liveMode, riskPct: _liveRisk, ...liveRest } = DEFAULT_RISK_POLICY_LIVE;
    expect(paperRest).toEqual(liveRest);
    expect(DEFAULT_RISK_POLICY_PAPER.mode).toBe("PAPER");
    expect(DEFAULT_RISK_POLICY_LIVE.mode).toBe("LIVE");
    expect(DEFAULT_RISK_POLICY_PAPER.riskPct).toBe(0.005);
    expect(DEFAULT_RISK_POLICY_LIVE.riskPct).toBe(0.01);
  });

  it("giá trị mặc định theo R3 §3.3 + D-2 (paper 0,5%) + field mới V11-4b §6.2", () => {
    expect(DEFAULT_RISK_POLICY_PAPER.riskPct).toBe(0.005);
    expect(DEFAULT_RISK_POLICY_LIVE.riskPct).toBe(0.01);
    expect(DEFAULT_RISK_POLICY_PAPER.dailyLossLimitPct).toBe(0.02);
    expect(DEFAULT_RISK_POLICY_PAPER.maxOpenPositions).toBe(3);
    expect(DEFAULT_RISK_POLICY_PAPER.maxPendingIntents).toBe(1);
    expect(DEFAULT_RISK_POLICY_PAPER.maxLot).toBeNull();
    expect(DEFAULT_RISK_POLICY_PAPER.newsPauseMin).toBe(15);
    expect(DEFAULT_RISK_POLICY_PAPER.maxTotalOpenRiskPct).toBe(0.02);
    expect(DEFAULT_RISK_POLICY_PAPER.maxDrawdownPct).toBe(0.1);
    expect(DEFAULT_RISK_POLICY_PAPER.allowedSymbols).toEqual([
      "XAUUSD",
      "XAGUSD",
      "BTCUSDT",
      "ETHUSDT",
    ]);
  });
});

describe("validateRiskPolicy", () => {
  it("policy mặc định hợp lệ", () => {
    expect(validateRiskPolicy(DEFAULT_RISK_POLICY_PAPER)).toEqual([]);
    expect(validateRiskPolicy(DEFAULT_RISK_POLICY_LIVE)).toEqual([]);
  });

  it("mode khác PAPER/LIVE bị lỗi", () => {
    expect(validateRiskPolicy(validPolicy({ mode: "DEMO" as "PAPER" }))).toHaveLength(1);
  });

  it("riskPct ngoài 0.1%–5% bị lỗi", () => {
    expect(validateRiskPolicy(validPolicy({ riskPct: 0.0005 }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ riskPct: 0.06 }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ riskPct: 0.001 }))).toEqual([]);
    expect(validateRiskPolicy(validPolicy({ riskPct: 0.05 }))).toEqual([]);
  });

  it("dailyLossLimitPct ngoài 0.5%–10% bị lỗi", () => {
    expect(validateRiskPolicy(validPolicy({ dailyLossLimitPct: 0.004 }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ dailyLossLimitPct: 0.11 }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ dailyLossLimitPct: 0.005 }))).toEqual([]);
    expect(validateRiskPolicy(validPolicy({ dailyLossLimitPct: 0.1 }))).toEqual([]);
  });

  it("maxOpenPositions phải là số nguyên 1–10", () => {
    expect(validateRiskPolicy(validPolicy({ maxOpenPositions: 0 }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ maxOpenPositions: 11 }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ maxOpenPositions: 2.5 }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ maxOpenPositions: 10 }))).toEqual([]);
  });

  it("maxPendingIntents khác 1 bị lỗi (cố định ở lát cắt 1)", () => {
    expect(validateRiskPolicy(validPolicy({ maxPendingIntents: 2 }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ maxPendingIntents: 0 }))).toHaveLength(1);
  });

  it("maxLot phải dương hoặc null", () => {
    expect(validateRiskPolicy(validPolicy({ maxLot: 0 }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ maxLot: -1 }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ maxLot: 0.5 }))).toEqual([]);
    expect(validateRiskPolicy(validPolicy({ maxLot: null }))).toEqual([]);
  });

  it("newsPauseMin phải là số nguyên 0–60", () => {
    expect(validateRiskPolicy(validPolicy({ newsPauseMin: -1 }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ newsPauseMin: 61 }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ newsPauseMin: 0 }))).toEqual([]);
    expect(validateRiskPolicy(validPolicy({ newsPauseMin: 60 }))).toEqual([]);
  });

  it("allowedSymbols rỗng, trống hoặc trùng bị lỗi", () => {
    expect(validateRiskPolicy(validPolicy({ allowedSymbols: [] }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ allowedSymbols: ["XAUUSD", ""] }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ allowedSymbols: ["XAUUSD", "XAUUSD"] }))).toHaveLength(
      1,
    );
    expect(validateRiskPolicy(validPolicy({ allowedSymbols: ["XAUUSD"] }))).toEqual([]);
  });

  it("liệt kê nhiều lỗi cùng lúc", () => {
    const errors = validateRiskPolicy(
      validPolicy({ riskPct: 0.5, maxOpenPositions: 99, allowedSymbols: [] }),
    );
    expect(errors.length).toBe(3);
  });

  it("pendingIncrease hop le (MT5-19): ngay YYYY-MM-DD + gia tri trong gioi han", () => {
    expect(
      validateRiskPolicy(
        validPolicy({
          pendingIncrease: { effectiveDay: "2026-12-01", dailyLossLimitPct: 0.05 },
        }),
      ),
    ).toEqual([]);
    expect(
      validateRiskPolicy(
        validPolicy({
          pendingIncrease: { effectiveDay: "2026-12-01", maxOpenPositions: 5, maxLot: null },
        }),
      ),
    ).toEqual([]);
    expect(validateRiskPolicy(validPolicy({ pendingIncrease: null }))).toEqual([]);
  });

  it("pendingIncrease sai ngay hoac ngoai gioi han bi loi", () => {
    expect(
      validateRiskPolicy(
        validPolicy({
          pendingIncrease: { effectiveDay: "01/12/2026", dailyLossLimitPct: 0.05 },
        }),
      ),
    ).toHaveLength(1);
    expect(
      validateRiskPolicy(
        validPolicy({
          pendingIncrease: { effectiveDay: "2026-12-01", dailyLossLimitPct: 0.2 },
        }),
      ),
    ).toHaveLength(1);
    expect(
      validateRiskPolicy(
        validPolicy({
          pendingIncrease: { effectiveDay: "2026-12-01", maxOpenPositions: 11 },
        }),
      ),
    ).toHaveLength(1);
    expect(
      validateRiskPolicy(
        validPolicy({
          pendingIncrease: { effectiveDay: "2026-12-01", maxLot: 0 },
        }),
      ),
    ).toHaveLength(1);
  });
});

describe("validateRiskPolicy — field mới V11-4b §6.4 (0 < pct <= 0,5)", () => {
  it("thieu 2 field moi (config cu) van hop le — dung mac dinh khi doc", () => {
    const { maxTotalOpenRiskPct: _a, maxDrawdownPct: _b, ...old } = validPolicy();
    expect(validateRiskPolicy(old)).toEqual([]);
  });

  it("gia tri bien 0,5 hop le; 0 hoac > 0,5 hoac NaN thi loi", () => {
    expect(validateRiskPolicy(validPolicy({ maxTotalOpenRiskPct: 0.5 }))).toEqual([]);
    expect(validateRiskPolicy(validPolicy({ maxDrawdownPct: 0.5 }))).toEqual([]);
    expect(validateRiskPolicy(validPolicy({ maxTotalOpenRiskPct: 0 }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ maxDrawdownPct: 0 }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ maxTotalOpenRiskPct: 0.51 }))).toHaveLength(1);
    expect(validateRiskPolicy(validPolicy({ maxDrawdownPct: Number.NaN }))).toHaveLength(1);
  });
});
