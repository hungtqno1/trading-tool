import { describe, expect, it } from "vitest";
import { evaluateRule } from "./evaluator.js";
import type { EvalContext } from "./evaluator.js";
import {
  DEFAULT_ADX_THRESHOLD,
  createPriceRule,
  createTrendMomentumRules,
  isValidAdxThreshold,
  normalizeAdxThreshold,
} from "./presets.js";
import { validateRule } from "./rules.js";

function trendCtx(overrides: Partial<EvalContext> = {}): EvalContext {
  return {
    price: 3669,
    prevPrice: 3668,
    atr: 5,
    nowMs: 10_000,
    prevNowMs: 9_000,
    candleRemainingSec: 120,
    indicators: {
      "ema-cloud": { fast: 3670, slow: 3660 },
      supertrend: { value: 3650, dir: 1 },
      rsi: { value: 62, ma: 58 },
      adx: { adx: 25, plusDi: 20, minusDi: 10 },
    },
    prevIndicators: {
      "ema-cloud": { fast: 3665, slow: 3660 },
      supertrend: { value: 3650, dir: 1 },
      rsi: { value: 55, ma: 58 },
      adx: { adx: 24, plusDi: 20, minusDi: 10 },
    },
    ...overrides,
  };
}

describe("createTrendMomentumRules", () => {
  it("tra ve 2 rule BUY + SELL, id/name khac nhau, deu hop le theo validateRule", () => {
    const [buy, sell] = createTrendMomentumRules("XAUUSD", "M9");
    expect(buy).toBeDefined();
    expect(sell).toBeDefined();
    expect(buy!.side).toBe("BUY");
    expect(sell!.side).toBe("SELL");
    expect(buy!.id).not.toBe(sell!.id);
    expect(buy!.symbol).toBe("XAUUSD");
    expect(buy!.timeframe).toBe("M9");
    expect(buy!.enabled).toBe(true);
    expect(buy!.leadTimeSec).toBe(60);
    expect(buy!.stabilitySec).toBe(3);
    expect(buy!.cooldownBars).toBe(1);
    expect(buy!.logic).toBe("AND");
    expect(() => validateRule(buy!)).not.toThrow();
    expect(() => validateRule(sell!)).not.toThrow();
  });

  it("BUY dung 4 dieu kien mau (key that da kiem chung)", () => {
    const [buy] = createTrendMomentumRules("XAUUSD", "M9");
    expect(buy!.conditions).toEqual([
      { left: "ema-cloud.fast", op: ">", right: "ema-cloud.slow" },
      { left: "supertrend.dir", op: "==", right: 1 },
      { left: "rsi.value", op: "crossAbove", right: "rsi.ma" },
      { left: "adx.adx", op: ">", right: 20 },
    ]);
  });

  it("SELL doi xung BUY", () => {
    const [, sell] = createTrendMomentumRules("XAUUSD", "M9");
    expect(sell!.conditions).toEqual([
      { left: "ema-cloud.fast", op: "<", right: "ema-cloud.slow" },
      { left: "supertrend.dir", op: "==", right: -1 },
      { left: "rsi.value", op: "crossBelow", right: "rsi.ma" },
      { left: "adx.adx", op: ">", right: 20 },
    ]);
  });

  it("BUY met khi du 4 dieu kien; thieu 1 dieu kien (ADX <= 20) thi khong met", () => {
    const [buy] = createTrendMomentumRules("XAUUSD", "M9");
    const met = evaluateRule(buy!, trendCtx());
    expect(met.met).toBe(true);
    expect(met.kind).toBe("conditions");
    const weakAdx = evaluateRule(
      buy!,
      trendCtx({
        indicators: { ...trendCtx().indicators, adx: { adx: 18, plusDi: 20, minusDi: 10 } },
      }),
    );
    expect(weakAdx.met).toBe(false);
  });

  it("SELL met khi du 4 dieu kien doi xung", () => {
    const [, sell] = createTrendMomentumRules("XAUUSD", "M9");
    const c = trendCtx({
      indicators: {
        "ema-cloud": { fast: 3650, slow: 3660 },
        supertrend: { value: 3680, dir: -1 },
        rsi: { value: 38, ma: 42 },
        adx: { adx: 25, plusDi: 10, minusDi: 20 },
      },
      prevIndicators: {
        "ema-cloud": { fast: 3655, slow: 3660 },
        supertrend: { value: 3680, dir: -1 },
        rsi: { value: 45, ma: 42 },
        adx: { adx: 24, plusDi: 10, minusDi: 20 },
      },
    });
    expect(evaluateRule(sell!, c).met).toBe(true);
  });

  it("V11-4a (D-51): ten preset dung Tăng/Giảm, khong MUA/BÁN", () => {
    const [buy, sell] = createTrendMomentumRules("XAUUSD", "M9");
    expect(buy!.name).toBe("Xu hướng + Động lượng — Tăng — XAUUSD M9");
    expect(sell!.name).toBe("Xu hướng + Động lượng — Giảm — XAUUSD M9");
    expect(buy!.name).not.toMatch(/MUA|BÁN|BUY|SELL/);
    expect(sell!.name).not.toMatch(/MUA|BÁN|BUY|SELL/);
  });

  it("B39: adxThreshold tuy chinh duoc ca BUY lan SELL", () => {
    const [buy, sell] = createTrendMomentumRules("XAUUSD", "M9", 25);
    expect(buy!.conditions[3]).toEqual({ left: "adx.adx", op: ">", right: 25 });
    expect(sell!.conditions[3]).toEqual({ left: "adx.adx", op: ">", right: 25 });
    expect(() => validateRule(buy!)).not.toThrow();
    expect(() => validateRule(sell!)).not.toThrow();
    // Nguong 25: ADX 26 met, ADX 24 khong met (cac dieu kien khac du).
    const strongAdx = trendCtx({
      indicators: { ...trendCtx().indicators, adx: { adx: 26, plusDi: 20, minusDi: 10 } },
    });
    expect(evaluateRule(buy!, strongAdx).met).toBe(true);
    const weakAdx = trendCtx({
      indicators: { ...trendCtx().indicators, adx: { adx: 24, plusDi: 20, minusDi: 10 } },
    });
    expect(evaluateRule(buy!, weakAdx).met).toBe(false);
  });

  it("B39: khong truyen adxThreshold thi mac dinh 20 (hanh vi cu)", () => {
    const [buy, sell] = createTrendMomentumRules("XAUUSD", "M9");
    expect(buy!.conditions[3]).toEqual({ left: "adx.adx", op: ">", right: 20 });
    expect(sell!.conditions[3]).toEqual({ left: "adx.adx", op: ">", right: 20 });
    expect(DEFAULT_ADX_THRESHOLD).toBe(20);
  });
});

describe("normalizeAdxThreshold (B39)", () => {
  it("so > 0 giu nguyen (kep toi da 100); undefined/NaN/0/am thi ve 20", () => {
    expect(normalizeAdxThreshold(25)).toBe(25);
    expect(normalizeAdxThreshold(20)).toBe(20);
    expect(normalizeAdxThreshold(0.5)).toBe(0.5);
    expect(normalizeAdxThreshold(100)).toBe(100);
    expect(normalizeAdxThreshold(101)).toBe(100);
    expect(normalizeAdxThreshold(200)).toBe(100);
    expect(normalizeAdxThreshold(undefined)).toBe(20);
    expect(normalizeAdxThreshold(Number.NaN)).toBe(20);
    expect(normalizeAdxThreshold(0)).toBe(20);
    expect(normalizeAdxThreshold(-5)).toBe(20);
    expect(normalizeAdxThreshold(Number.POSITIVE_INFINITY)).toBe(20);
  });
});

describe("isValidAdxThreshold (B39, R5 ra)", () => {
  it("chi nhan so huu han tu 1 den 100", () => {
    expect(isValidAdxThreshold(25)).toBe(true);
    expect(isValidAdxThreshold(1)).toBe(true);
    expect(isValidAdxThreshold(100)).toBe(true);
    expect(isValidAdxThreshold(0.5)).toBe(true);
    expect(isValidAdxThreshold(0)).toBe(false);
    expect(isValidAdxThreshold(-5)).toBe(false);
    expect(isValidAdxThreshold(101)).toBe(false);
    expect(isValidAdxThreshold(200)).toBe(false);
    expect(isValidAdxThreshold(Number.NaN)).toBe(false);
    expect(isValidAdxThreshold(Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe("createPriceRule (FR-12)", () => {
  it("above: price >= price; below: price <= price", () => {
    const above = createPriceRule("XAUUSD", "M5", 3700, "above");
    const below = createPriceRule("XAUUSD", "M5", 3600, "below");
    expect(above.conditions).toEqual([{ left: "price", op: ">=", right: 3700 }]);
    expect(below.conditions).toEqual([{ left: "price", op: "<=", right: 3600 }]);
    expect(above.side).toBe("BUY");
    expect(below.side).toBe("SELL");
  });

  it("name, channels, cooldown, leadTime, stability theo yeu cau", () => {
    const r = createPriceRule("BTCUSDT", "M15", 95000, "above");
    expect(r.name).toBe("Cảnh báo giá BTCUSDT @ 95000");
    expect(r.channels).toEqual(["popup", "sound", "toast"]);
    expect(r.cooldownBars).toBe(1);
    expect(r.leadTimeSec).toBe(60);
    expect(r.stabilitySec).toBe(3);
    expect(r.enabled).toBe(true);
    expect(() => validateRule(r)).not.toThrow();
  });

  it("danh gia dung: above met khi gia cham nguong, below khong met khi gia tren nguong", () => {
    const above = createPriceRule("XAUUSD", "M5", 3700, "above");
    const c: EvalContext = {
      price: 3700,
      prevPrice: 3699,
      atr: 5,
      nowMs: 10_000,
      prevNowMs: 9_000,
      candleRemainingSec: 60,
      indicators: {},
      prevIndicators: {},
    };
    expect(evaluateRule(above, c).met).toBe(true);
    expect(evaluateRule(above, { ...c, price: 3699 }).met).toBe(false);
    const below = createPriceRule("XAUUSD", "M5", 3600, "below");
    expect(evaluateRule(below, { ...c, price: 3700 }).met).toBe(false);
    expect(evaluateRule(below, { ...c, price: 3599 }).met).toBe(true);
  });
});
