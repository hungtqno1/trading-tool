import { describe, expect, it } from "vitest";
import { createTrendMomentumRules } from "./presets.js";
import {
  DEFAULT_SL_ATR,
  DEFAULT_TP_ATR,
  SLTP_ATR_PERIOD,
  riskHintMultipliers,
  suggestSlTp,
  suggestSlTpForRule,
} from "./sltp.js";
import type { AlertRule } from "./types.js";

function makeRule(patch: Partial<AlertRule> = {}): AlertRule {
  return {
    id: "r1",
    name: "Test",
    enabled: true,
    symbol: "XAUUSD",
    timeframe: "M1",
    side: "BUY",
    leadTimeSec: 60,
    stabilitySec: 3,
    logic: "AND",
    conditions: [{ left: "price", op: ">=", right: 100 }],
    channels: ["popup"],
    cooldownBars: 1,
    ...patch,
  };
}

describe("SL/TP theo ATR — FR-17", () => {
  it("hang so mac dinh: SL 1,5xATR / TP 3xATR, ATR(14)", () => {
    expect(DEFAULT_SL_ATR).toBe(1.5);
    expect(DEFAULT_TP_ATR).toBe(3.0);
    expect(SLTP_ATR_PERIOD).toBe(14);
  });

  it("BUY: SL = gia vao - 1,5*ATR, TP = gia vao + 3*ATR (tinh tay)", () => {
    // Gia vao 3669,91; ATR 5,00 -> SL = 3669,91 - 7,50 = 3662,41;
    // TP = 3669,91 + 15,00 = 3684,91; risk 7,5; reward 15; R:R = 2.
    const s = suggestSlTp(3669.91, "BUY", 5);
    expect(s).not.toBeNull();
    expect(s?.stopLoss).toBeCloseTo(3662.41, 10);
    expect(s?.takeProfit).toBeCloseTo(3684.91, 10);
    expect(s?.risk).toBeCloseTo(7.5, 10);
    expect(s?.reward).toBeCloseTo(15, 10);
    expect(s?.riskReward).toBeCloseTo(2, 10);
    expect(s?.atr).toBe(5);
    expect(s?.slAtr).toBe(1.5);
    expect(s?.tpAtr).toBe(3.0);
  });

  it("SELL: SL nam tren gia vao, TP nam duoi gia vao (tinh tay)", () => {
    // Gia vao 3700; ATR 2 -> SL = 3700 + 3 = 3703; TP = 3700 - 6 = 3694.
    const s = suggestSlTp(3700, "SELL", 2);
    expect(s?.stopLoss).toBeCloseTo(3703, 10);
    expect(s?.takeProfit).toBeCloseTo(3694, 10);
    expect(s?.risk).toBeCloseTo(3, 10);
    expect(s?.reward).toBeCloseTo(6, 10);
    expect(s?.riskReward).toBeCloseTo(2, 10);
  });

  it("he so tuy chinh: SL 2xATR / TP 4xATR", () => {
    // Gia vao 100; ATR 4 -> SL = 100 - 8 = 92; TP = 100 + 16 = 116.
    const s = suggestSlTp(100, "BUY", 4, { slAtr: 2, tpAtr: 4 });
    expect(s?.stopLoss).toBe(92);
    expect(s?.takeProfit).toBe(116);
    expect(s?.riskReward).toBe(2);
  });

  it("chua co ATR hop le thi tra null (khong dua so gia)", () => {
    expect(suggestSlTp(100, "BUY", null)).toBeNull();
    expect(suggestSlTp(100, "BUY", undefined)).toBeNull();
    expect(suggestSlTp(100, "BUY", 0)).toBeNull();
    expect(suggestSlTp(100, "BUY", -1)).toBeNull();
    expect(suggestSlTp(100, "BUY", Number.NaN)).toBeNull();
  });

  it("gia vao / he so khong hop le thi throw", () => {
    expect(() => suggestSlTp(0, "BUY", 5)).toThrow(RangeError);
    expect(() => suggestSlTp(-100, "BUY", 5)).toThrow(RangeError);
    expect(() => suggestSlTp(100, "BUY", 5, { slAtr: 0, tpAtr: 3 })).toThrow(RangeError);
    expect(() => suggestSlTp(100, "BUY", 5, { slAtr: 1.5, tpAtr: -3 })).toThrow(RangeError);
  });

  it("riskHintMultipliers: lay tu rule.riskHint, mac dinh 1,5/3,0 khi khong co", () => {
    expect(riskHintMultipliers(makeRule())).toEqual({ slAtr: 1.5, tpAtr: 3.0 });
    expect(riskHintMultipliers(makeRule({ riskHint: { slAtr: 2, tpAtr: 4 } }))).toEqual({
      slAtr: 2,
      tpAtr: 4,
    });
    expect(() => riskHintMultipliers(makeRule({ riskHint: { slAtr: -1, tpAtr: 3 } }))).toThrow(
      RangeError,
    );
  });

  it("suggestSlTpForRule: dung riskHint cua rule", () => {
    // Rule riskHint 2/4, gia vao 100, ATR 4 -> SL 92, TP 116.
    const s = suggestSlTpForRule(makeRule({ riskHint: { slAtr: 2, tpAtr: 4 } }), 100, 4);
    expect(s?.stopLoss).toBe(92);
    expect(s?.takeProfit).toBe(116);
  });

  it("preset GĐ4 dung chung he so mac dinh (khong hard-code rieng)", () => {
    const [buy, sell] = createTrendMomentumRules("XAUUSD", "M5");
    expect(buy?.riskHint).toEqual({ slAtr: DEFAULT_SL_ATR, tpAtr: DEFAULT_TP_ATR });
    expect(sell?.riskHint).toEqual({ slAtr: DEFAULT_SL_ATR, tpAtr: DEFAULT_TP_ATR });
    // Goi y tu preset: gia vao 3660, ATR 5 -> BUY SL 3652,50 / TP 3675.
    const s = suggestSlTpForRule(buy as AlertRule, 3660, 5);
    expect(s?.stopLoss).toBeCloseTo(3652.5, 10);
    expect(s?.takeProfit).toBeCloseTo(3675, 10);
  });
});
