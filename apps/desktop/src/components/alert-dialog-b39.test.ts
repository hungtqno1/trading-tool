/**
 * B39 — Nguong ADX cho preset xu huong + sua quy tac da tao (v0.2.0, D-31).
 *
 * Test o tang logic (vitest chay node, khong render React — phan render
 * do Founder kiem tay tren .msi moi):
 *  (a) buildTrendMomentumRule: ADX mac dinh 20 khi khong truyen nguong;
 *      truyen 25 thi ca BUY lan SELL co adx.adx > 25;
 *  (b) editRulePatch: chi lay cac truong dialog duoc sua, khong mang id;
 *  (c) CUSTOM_LEFTS/CUSTOM_OPS cua dialog khop danh sach cho phep o
 *      package (khoa chong lech — draftRuleEdit dung danh sach package);
 *  (d) luong sua dau-cuoi qua store that: tao rule xu huong ADX 20,
 *      build lai voi ADX 25 roi updateAlertRule — id khong doi, dieu kien
 *      moi co adx > 25, trang thai bat/tat giu nguyen.
 */

import { describe, expect, it } from "vitest";
import { EDITABLE_CUSTOM_LEFTS, EDITABLE_CUSTOM_OPS } from "@goldpulse/alerts";
import { CUSTOM_LEFTS, CUSTOM_OPS, buildTrendMomentumRule, editRulePatch } from "./AlertDialog.js";
import { useAppStore } from "../store.js";

const BASE = {
  symbol: "XAUUSD",
  timeframe: "M9",
  side: "BUY" as const,
  leadTimeSec: 60,
  cooldownBars: 1,
  channels: ["popup"] as const,
};

describe("buildTrendMomentumRule — nguong ADX (B39 A)", () => {
  it("khong truyen adxThreshold thi ADX > 20 (hanh vi cu)", () => {
    const rule = buildTrendMomentumRule({ ...BASE, channels: [...BASE.channels] });
    expect(rule.conditions[3]).toEqual({ left: "adx.adx", op: ">", right: 20 });
  });

  it("truyen adxThreshold 25 thi ca BUY lan SELL co ADX > 25", () => {
    const buy = buildTrendMomentumRule({
      ...BASE,
      channels: [...BASE.channels],
      adxThreshold: 25,
    });
    expect(buy.conditions[3]).toEqual({ left: "adx.adx", op: ">", right: 25 });
    const sell = buildTrendMomentumRule({
      ...BASE,
      side: "SELL",
      channels: [...BASE.channels],
      adxThreshold: 25,
    });
    expect(sell.conditions[3]).toEqual({ left: "adx.adx", op: ">", right: 25 });
    expect(sell.conditions[0]).toEqual({
      left: "ema-cloud.fast",
      op: "<",
      right: "ema-cloud.slow",
    });
  });

  it("adxThreshold khong hop le thi ve 20 (normalize o tang pure)", () => {
    const rule = buildTrendMomentumRule({
      ...BASE,
      channels: [...BASE.channels],
      adxThreshold: Number.NaN,
    });
    expect(rule.conditions[3]).toEqual({ left: "adx.adx", op: ">", right: 20 });
  });

  it("adxThreshold 200 thi kep ve 100, khong tao quy tac 'chet' (R5 ra B39)", () => {
    const rule = buildTrendMomentumRule({
      ...BASE,
      channels: [...BASE.channels],
      adxThreshold: 200,
    });
    expect(rule.conditions[3]).toEqual({ left: "adx.adx", op: ">", right: 100 });
  });
});

describe("editRulePatch (B39 B)", () => {
  it("chi lay ten/huong/dieu kien/lead/cooldown/kenh — khong mang id", () => {
    const built = buildTrendMomentumRule({
      ...BASE,
      channels: [...BASE.channels],
      adxThreshold: 25,
    });
    const patch = editRulePatch(built);
    expect(patch).toEqual({
      name: built.name,
      side: "BUY",
      conditions: built.conditions,
      leadTimeSec: 60,
      cooldownBars: 1,
      channels: ["popup"],
      // V11-4a: patch mang ca preMode (mac dinh window).
      preMode: "window",
    });
    expect("id" in patch).toBe(false);
    expect(patch.conditions?.[3]).toEqual({ left: "adx.adx", op: ">", right: 25 });
  });
});

describe("CUSTOM_LEFTS/CUSTOM_OPS khop danh sach package", () => {
  it("gia tri ve trai cua dialog dung danh sach cho phep", () => {
    expect(CUSTOM_LEFTS.map((o) => o.value)).toEqual([...EDITABLE_CUSTOM_LEFTS]);
  });

  it("toan tu cua dialog dung danh sach cho phep", () => {
    expect([...CUSTOM_OPS]).toEqual([...EDITABLE_CUSTOM_OPS]);
  });
});

describe("luong sua quy tac qua store that (B39 B)", () => {
  it("doi ADX 20 -> 25: id khong doi, dieu kien moi co adx > 25, van bat", () => {
    const s = () => useAppStore.getState();
    const original = buildTrendMomentumRule({ ...BASE, channels: [...BASE.channels] });
    expect(original.conditions[3]).toEqual({ left: "adx.adx", op: ">", right: 20 });
    s().addAlertRule(original);
    try {
      expect(s().rules.find((r) => r.id === original.id)?.enabled).toBe(true);

      const rebuilt = buildTrendMomentumRule({
        symbol: original.symbol,
        timeframe: original.timeframe,
        side: "BUY",
        leadTimeSec: 30,
        cooldownBars: 2,
        channels: ["popup", "sound"],
        adxThreshold: 25,
      });
      s().updateAlertRule(original.id, editRulePatch(rebuilt));

      const after = s().rules.find((r) => r.id === original.id);
      expect(after).toBeDefined();
      expect(after?.id).toBe(original.id);
      expect(after?.conditions[3]).toEqual({ left: "adx.adx", op: ">", right: 25 });
      expect(after?.enabled).toBe(true);
      expect(after?.leadTimeSec).toBe(30);
      expect(after?.cooldownBars).toBe(2);
      expect(after?.channels).toEqual(["popup", "sound"]);
      expect(after?.symbol).toBe("XAUUSD");
      expect(after?.timeframe).toBe("M9");
      // Khong doi duoc id qua patch (store giu id cu).
      s().updateAlertRule(original.id, { id: "khac" });
      expect(s().rules.find((r) => r.id === original.id)).toBeDefined();
    } finally {
      s().removeAlertRule(original.id);
    }
  });
});
