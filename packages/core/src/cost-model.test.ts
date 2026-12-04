import { describe, expect, it } from "vitest";
import {
  DEFAULT_COST_MODEL,
  SPREAD_NOTE_NO_DATA,
  applyEntryCost,
  applyExitCost,
  computeTradeCosts,
  pnlMoney,
  pnlR,
  validateCostModel,
} from "./cost-model.js";
import type { CostModel } from "./cost-model.js";
import type { ContractSpec as CoreContractSpec } from "./contract-specs.js";

/**
 * Kiem chung bang TINH TAY — V11-5 §1/§10.3 buoc 1 (D-3).
 *
 * Gia goc 2000,00 / muc thoat 2010,00. Spread 0,40 -> spread/2 = 0,20.
 * Slippage 0,10. Vao BUY = gia + truot + spread/2; vao SELL = gia -
 * truot - spread/2; thoat BUY = muc - truot - spread/2; thoat SELL =
 * muc + truot + spread/2 (thoat luon bat loi hon muc).
 *
 * Spec XAUUSD mau (D-60): tick 0,01, tickValue 1 USD. Volume 0,10 lot.
 * spreadCost = spread x (tickValue/tickSize) x volume = 0,40 x 100 x
 * 0,10 = 4,00. slippageCost = 2 x 0,10 x 100 x 0,10 = 2,00. fee 5 ->
 * total 11,00.
 */

const XAUUSD: CoreContractSpec = {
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

const NO_SPREAD_SLIP: CostModel = {
  spread: null,
  slippage: 0.1,
  feePerTrade: 0,
  version: "v11.5.0",
};
const WITH_SPREAD_SLIP: CostModel = {
  spread: 0.4,
  slippage: 0.1,
  feePerTrade: 5,
  version: "v11.5.0",
};

describe("Cost model — V11-5 §1 (D-3)", () => {
  it("mac dinh: spread null, slippage 0, fee 0 (O-V11-5-1)", () => {
    expect(DEFAULT_COST_MODEL).toEqual({
      spread: null,
      slippage: 0,
      feePerTrade: 0,
      version: "v11.5.0",
    });
    expect(applyEntryCost("BUY", 2000, DEFAULT_COST_MODEL)).toBe(2000);
    expect(applyExitCost("SELL", 2010, DEFAULT_COST_MODEL)).toBe(2010);
  });

  it("TC-21/§1.2 — 5 case tinh tay vao/ra x BUY/SELL x spread null/co", () => {
    // 1. Vao BUY, spread null, slippage 0,10 -> 2000 + 0,10.
    expect(applyEntryCost("BUY", 2000, NO_SPREAD_SLIP)).toBeCloseTo(2000.1, 10);
    // 2. Vao BUY, spread 0,40, slippage 0,10 -> 2000 + 0,10 + 0,20.
    expect(applyEntryCost("BUY", 2000, WITH_SPREAD_SLIP)).toBeCloseTo(2000.3, 10);
    // 3. Vao SELL, spread 0,40, slippage 0,10 -> 2000 - 0,10 - 0,20.
    expect(applyEntryCost("SELL", 2000, WITH_SPREAD_SLIP)).toBeCloseTo(1999.7, 10);
    // 4. Thoat BUY o muc 2010, spread 0,40, slippage 0,10 -> 2010 - 0,30.
    expect(applyExitCost("BUY", 2010, WITH_SPREAD_SLIP)).toBeCloseTo(2009.7, 10);
    // 5. Thoat SELL o muc 2010, spread null, slippage 0,10 -> 2010 + 0,10.
    expect(applyExitCost("SELL", 2010, NO_SPREAD_SLIP)).toBeCloseTo(2010.1, 10);
  });

  it("computeTradeCosts: breakdown spread 4 + truot 2 + fee 5 = 11", () => {
    const costs = computeTradeCosts(2000.3, 2009.7, "BUY", 0.1, XAUUSD, WITH_SPREAD_SLIP);
    expect(costs.spreadCost).toBeCloseTo(4, 10);
    expect(costs.slippageCost).toBeCloseTo(2, 10);
    expect(costs.fee).toBe(5);
    expect(costs.total).toBeCloseTo(11, 10);
    expect(costs.spreadNote).toBeNull();
  });

  it("computeTradeCosts: spread null -> spreadCost 0 + ghi chu D-21", () => {
    const costs = computeTradeCosts(2000.1, 2009.9, "BUY", 0.1, XAUUSD, NO_SPREAD_SLIP);
    expect(costs.spreadCost).toBe(0);
    expect(costs.slippageCost).toBeCloseTo(2, 10);
    expect(costs.fee).toBe(0);
    expect(costs.total).toBeCloseTo(2, 10);
    expect(costs.spreadNote).toBe(SPREAD_NOTE_NO_DATA);
    expect(SPREAD_NOTE_NO_DATA).toBe("không cộng spread (không có dữ liệu spread)");
  });

  it("pnlMoney theo RiskGate: BUY 2000 -> 2010, 0,10 lot = 100 USD", () => {
    expect(pnlMoney(2000, 2010, "BUY", 0.1, XAUUSD)).toBeCloseTo(100, 10);
    // SELL doi xung: 2010 -> 2000 cung lai 100 USD.
    expect(pnlMoney(2010, 2000, "SELL", 0.1, XAUUSD)).toBeCloseTo(100, 10);
    // SELL thua: 2000 -> 2010 = -100 USD.
    expect(pnlMoney(2000, 2010, "SELL", 0.1, XAUUSD)).toBeCloseTo(-100, 10);
  });

  it("pnlR: TC-31 cross-check — 100 USD / risk 50 USD = 2,0R; null khi khong co riskAmount", () => {
    // TC-31: equity 10.000, risk 0,5% = 50 USD, SL 5,00, tick 0,01,
    // tickValue 1 -> RiskPer1Lot 500 -> 0,10 lot.
    expect(pnlR(100, 50)).toBe(2);
    expect(pnlR(-25, 50)).toBe(-0.5);
    expect(pnlR(100, null)).toBeNull();
    expect(pnlR(100, 0)).toBeNull();
    expect(pnlR(100, -10)).toBeNull();
  });

  it("validate: slippage/fee/spread am, NaN, version sai thi throw", () => {
    expect(() =>
      validateCostModel({ spread: null, slippage: -0.1, feePerTrade: 0, version: "v11.5.0" }),
    ).toThrow("slippage");
    expect(() =>
      validateCostModel({ spread: null, slippage: 0, feePerTrade: -1, version: "v11.5.0" }),
    ).toThrow("feePerTrade");
    expect(() =>
      validateCostModel({ spread: -0.1, slippage: 0, feePerTrade: 0, version: "v11.5.0" }),
    ).toThrow("spread");
    expect(() =>
      validateCostModel({ spread: null, slippage: Number.NaN, feePerTrade: 0, version: "v11.5.0" }),
    ).toThrow("slippage");
    expect(() =>
      validateCostModel({
        spread: null,
        slippage: 0,
        feePerTrade: 0,
        version: "v1.0" as never,
      }),
    ).toThrow("version");
    expect(() => applyEntryCost("BUY", Number.NaN, DEFAULT_COST_MODEL)).toThrow();
    expect(() => computeTradeCosts(2000, 2010, "BUY", 0, XAUUSD, DEFAULT_COST_MODEL)).toThrow(
      "volume",
    );
    expect(() =>
      computeTradeCosts(2000, 2010, "BUY", 0.1, { ...XAUUSD, tickSize: 0 }, DEFAULT_COST_MODEL),
    ).toThrow("tickSize");
  });

  it("re-export type: CostModel dung duoc tu @goldpulse/core", () => {
    const m: CostModel = DEFAULT_COST_MODEL;
    expect(m.version).toBe("v11.5.0");
  });
});
