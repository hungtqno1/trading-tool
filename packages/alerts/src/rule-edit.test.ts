import { describe, expect, it } from "vitest";
import type { AlertRule } from "./types.js";
import { createPriceRule, createTrendMomentumRules } from "./presets.js";
import { draftRuleEdit } from "./rule-edit.js";

function trendRule(side: "BUY" | "SELL", adxThreshold = 20): AlertRule {
  const [buy, sell] = createTrendMomentumRules("XAUUSD", "M9", adxThreshold);
  return (side === "BUY" ? buy : sell) as AlertRule;
}

describe("draftRuleEdit (B39)", () => {
  it("preset xu huong MUA: trich duoc ADX + lead/cooldown/kenh", () => {
    const draft = draftRuleEdit(trendRule("BUY", 25));
    expect(draft).toEqual({
      preset: "trend-buy",
      side: "BUY",
      adxThreshold: 25,
      leadTimeSec: 60,
      cooldownBars: 1,
      channels: ["popup", "sound", "toast", "telegram"],
    });
  });

  it("preset xu huong BAN: trich duoc ADX mac dinh 20", () => {
    const draft = draftRuleEdit(trendRule("SELL"));
    expect(draft?.preset).toBe("trend-sell");
    expect(draft?.side).toBe("SELL");
    expect(draft?.adxThreshold).toBe(20);
  });

  it("canh bao gia: trich duoc gia muc tieu + huong", () => {
    const above = createPriceRule("XAUUSD", "M5", 3700, "above");
    expect(draftRuleEdit(above)).toEqual({
      preset: "price",
      side: "BUY",
      targetPrice: 3700,
      leadTimeSec: 60,
      cooldownBars: 1,
      channels: ["popup", "sound", "toast"],
    });
    const below = createPriceRule("XAUUSD", "M5", 3600, "below");
    expect(draftRuleEdit(below)?.preset).toBe("price");
    expect(draftRuleEdit(below)?.side).toBe("SELL");
    expect(draftRuleEdit(below)?.targetPrice).toBe(3600);
  });

  it("quy tac tuy chinh 1 dieu kien: trich duoc trai/toan tu/phai", () => {
    const custom: AlertRule = {
      id: "c1",
      name: "Tùy chỉnh — XAUUSD M9",
      enabled: true,
      symbol: "XAUUSD",
      timeframe: "M9",
      side: "BUY",
      leadTimeSec: 30,
      stabilitySec: 3,
      logic: "AND",
      conditions: [{ left: "rsi.value", op: ">", right: 70 }],
      channels: ["popup"],
      cooldownBars: 2,
    };
    expect(draftRuleEdit(custom)).toEqual({
      preset: "custom",
      side: "BUY",
      customLeft: "rsi.value",
      customOp: ">",
      customRight: 70,
      leadTimeSec: 30,
      cooldownBars: 2,
      channels: ["popup"],
    });
  });

  it("nhieu dieu kien khong dung dang preset thi khong sua duoc", () => {
    const mixed: AlertRule = {
      ...trendRule("BUY"),
      id: "m1",
      conditions: [
        { left: "rsi.value", op: ">", right: 70 },
        { left: "macd.macd", op: ">", right: 0 },
      ],
    };
    expect(draftRuleEdit(mixed)).toBeNull();
  });

  it("du 4 dieu kien nhung sai dang preset (ADX khong phai >) thi khong sua duoc", () => {
    const wrongShape: AlertRule = {
      ...trendRule("BUY"),
      id: "m2",
      conditions: trendRule("BUY").conditions.map((c) =>
        c.left === "adx.adx" ? { ...c, op: "<" as const } : c,
      ),
    };
    expect(draftRuleEdit(wrongShape)).toBeNull();
  });

  it("canh bao gia lech huong/toan tu (>= nhung SELL) thi sua duoc dang tuy chinh", () => {
    // Khong khop dang gia (isPriceRule tra null) nhung roi xuong dang
    // tuy chinh (ve trai "price" + toan tu ">=" deu cho phep) — van sua
    // duoc, dieu kien giu nguyen, khong mat du lieu.
    const above = createPriceRule("XAUUSD", "M5", 3700, "above");
    const draft = draftRuleEdit({ ...above, side: "SELL" });
    expect(draft?.preset).toBe("custom");
    expect(draft?.side).toBe("SELL");
    expect(draft?.customLeft).toBe("price");
    expect(draft?.customOp).toBe(">=");
    expect(draft?.customRight).toBe(3700);
    const below = createPriceRule("XAUUSD", "M5", 3600, "below");
    const draft2 = draftRuleEdit({ ...below, side: "BUY" });
    expect(draft2?.preset).toBe("custom");
    expect(draft2?.customOp).toBe("<=");
    expect(draft2?.customRight).toBe(3600);
  });

  it("dieu kien tuy chinh co ve phai la dia chi thi khong sua duoc", () => {
    const ref: AlertRule = {
      id: "r1",
      name: "ref",
      enabled: true,
      symbol: "XAUUSD",
      timeframe: "M9",
      side: "BUY",
      leadTimeSec: 60,
      stabilitySec: 3,
      logic: "AND",
      conditions: [{ left: "rsi.value", op: "crossAbove", right: "rsi.ma" }],
      channels: ["popup"],
      cooldownBars: 1,
    };
    expect(draftRuleEdit(ref)).toBeNull();
  });

  it("ve trai tuy chinh khong nam trong danh sach cho phep thi khong sua duoc", () => {
    const odd: AlertRule = {
      id: "o1",
      name: "odd",
      enabled: true,
      symbol: "XAUUSD",
      timeframe: "M9",
      side: "BUY",
      leadTimeSec: 60,
      stabilitySec: 3,
      logic: "AND",
      conditions: [{ left: "obv.value", op: ">", right: 0 }],
      channels: ["popup"],
      cooldownBars: 1,
    };
    expect(draftRuleEdit(odd)).toBeNull();
  });

  it("rule mang proximity/projected thi khong sua duoc (dialog khong sua 2 truong do)", () => {
    const withProx: AlertRule = {
      ...trendRule("BUY"),
      id: "p1",
      proximity: { zone: "orderBlock.buy", atrMult: 0.5 },
    };
    expect(draftRuleEdit(withProx)).toBeNull();
    const withProj: AlertRule = {
      ...trendRule("BUY"),
      id: "p2",
      projected: { left: "rsi.value", right: "rsi.ma", withinSec: 60 },
    };
    expect(draftRuleEdit(withProj)).toBeNull();
  });

  it("preset xu huong lech side (BUY nhung dir -1) thi khong sua duoc", () => {
    const [, sell] = createTrendMomentumRules("XAUUSD", "M9");
    const mismatched: AlertRule = { ...sell!, id: "x1", side: "BUY" };
    expect(draftRuleEdit(mismatched as AlertRule)).toBeNull();
  });

  it("ADX la chuoi so van trich duoc (rule cu luu dang chuoi)", () => {
    const rule = trendRule("BUY", 25);
    const stringAdx: AlertRule = {
      ...rule,
      conditions: rule.conditions.map((c) => (c.left === "adx.adx" ? { ...c, right: "25" } : c)),
    };
    expect(draftRuleEdit(stringAdx)?.adxThreshold).toBe(25);
  });
});
