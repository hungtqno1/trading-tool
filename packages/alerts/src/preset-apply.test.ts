/**
 * Hotfix #4 (01/12/2026) — ap preset khong duoc tao rule trung noi dung.
 * Founder ap preset mau 2 lan -> 2 the XAUUSD BUY M9 giong het nhau:
 * handleApplyPreset cu chi tranh trung theo id (trung id thi cap id moi
 * va them lai), nen rule trung noi dung van duoc them.
 */
import { describe, expect, it } from "vitest";
import { createTrendMomentumRules } from "./presets.js";
import { planPresetApply, sameRuleContent } from "./preset-apply.js";
import type { AlertRule } from "./types.js";

function nextTestId(): () => string {
  let n = 0;
  return () => `new-id-${(n += 1)}`;
}

// Fixture: preset mau mac dinh 2 rule BUY/SELL (pattern `!` nhu presets.test.ts).
const presetRules = createTrendMomentumRules("XAUUSD", "M9");
const buy = presetRules[0]!;
const sell = presetRules[1]!;

describe("sameRuleContent — so sanh noi dung rule (khong tinh id/name)", () => {
  it("rule giong het nhau -> true", () => {
    expect(sameRuleContent(buy, { ...buy })).toBe(true);
  });

  it("khac id / ten / enabled / leadTimeSec nhung cung noi dung -> true", () => {
    const copy: AlertRule = {
      ...buy,
      id: "id-khac",
      name: "Ten khac",
      enabled: false,
      leadTimeSec: 120,
    };
    expect(sameRuleContent(buy, copy)).toBe(true);
  });

  it("khac symbol / side / timeframe / logic -> false", () => {
    expect(sameRuleContent(buy, { ...buy, symbol: "BTCUSDT" })).toBe(false);
    expect(sameRuleContent(buy, { ...buy, side: "SELL" })).toBe(false);
    expect(sameRuleContent(buy, { ...buy, timeframe: "M5" })).toBe(false);
    expect(sameRuleContent(buy, { ...buy, logic: "OR" })).toBe(false);
  });

  it("khac 1 dieu kien (right 20 -> 25) -> false", () => {
    const changed: AlertRule = {
      ...buy,
      conditions: buy.conditions.map((c) => (c.left === "adx.adx" ? { ...c, right: 25 } : c)),
    };
    expect(sameRuleContent(buy, changed)).toBe(false);
  });

  it("doi thu tu dieu kien -> false (thu tu la mot phan noi dung hien thi)", () => {
    const reordered: AlertRule = { ...buy, conditions: [...buy.conditions].reverse() };
    expect(sameRuleContent(buy, reordered)).toBe(false);
  });

  it("doi thu tu kenh -> true (thu tu kenh khong mang nghia)", () => {
    const reordered: AlertRule = { ...buy, channels: [...buy.channels].reverse() };
    expect(sameRuleContent(buy, reordered)).toBe(true);
  });

  it("thieu 1 kenh (bo telegram) -> false", () => {
    const fewer: AlertRule = {
      ...buy,
      channels: buy.channels.filter((c) => c !== "telegram"),
    };
    expect(sameRuleContent(buy, fewer)).toBe(false);
  });
});

describe("planPresetApply — ap preset bo qua rule trung noi dung", () => {
  const preset = presetRules;

  it("chua co rule nao -> them ca 2, giu nguyen id", () => {
    const plan = planPresetApply([], preset, nextTestId());
    expect(plan.toAdd.map((r) => r.id)).toEqual([buy.id, sell.id]);
    expect(plan.skipped).toBe(0);
    expect(plan.renamed).toBe(0);
  });

  it("ap cung preset lan 2 -> khong them rule nao (loi founder gap)", () => {
    const plan = planPresetApply(preset, preset, nextTestId());
    expect(plan.toAdd).toEqual([]);
    expect(plan.skipped).toBe(2);
    expect(plan.renamed).toBe(0);
  });

  it("rule cung noi dung nhung id khac -> bo qua, khong cap id moi", () => {
    const sameContentOtherId: AlertRule = { ...buy, id: "mot-id-khac" };
    const plan = planPresetApply([buy], [sameContentOtherId], nextTestId());
    expect(plan.toAdd).toEqual([]);
    expect(plan.skipped).toBe(1);
    expect(plan.renamed).toBe(0);
  });

  it("trung id nhung khac noi dung -> them voi id moi", () => {
    const sameIdOtherContent: AlertRule = { ...buy, id: buy.id, side: "SELL" };
    const plan = planPresetApply([buy], [sameIdOtherContent], nextTestId());
    expect(plan.toAdd).toHaveLength(1);
    expect(plan.toAdd[0]?.id).toBe("new-id-1");
    expect(plan.toAdd[0]?.side).toBe("SELL");
    expect(plan.skipped).toBe(0);
    expect(plan.renamed).toBe(1);
  });

  it("trong cung 1 preset co 2 rule giong nhau -> chi them 1", () => {
    const plan = planPresetApply([], [buy, { ...buy, id: "ban-sao" }], nextTestId());
    expect(plan.toAdd).toHaveLength(1);
    expect(plan.skipped).toBe(1);
  });

  it("rule moi that su (khac symbol) -> them giu nguyen id", () => {
    const otherSymbol: AlertRule = { ...buy, id: "btc-buy", symbol: "BTCUSDT" };
    const plan = planPresetApply([buy], [otherSymbol], nextTestId());
    expect(plan.toAdd.map((r) => r.id)).toEqual(["btc-buy"]);
    expect(plan.skipped).toBe(0);
    expect(plan.renamed).toBe(0);
  });
});
