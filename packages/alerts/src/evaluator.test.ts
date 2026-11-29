import { describe, expect, it } from "vitest";
import { evaluateRule, resolveOperand } from "./evaluator.js";
import type { EvalContext } from "./evaluator.js";
import type { AlertRule } from "./types.js";

function ctx(overrides: Partial<EvalContext> = {}): EvalContext {
  return {
    price: 100,
    prevPrice: 99,
    atr: 2,
    nowMs: 10_000,
    prevNowMs: 9_000,
    candleRemainingSec: 120,
    indicators: {},
    prevIndicators: {},
    ...overrides,
  };
}

function rule(overrides: Partial<AlertRule> = {}): AlertRule {
  return {
    id: "r1",
    name: "Test",
    enabled: true,
    symbol: "XAUUSD",
    timeframe: "M9",
    side: "BUY",
    leadTimeSec: 60,
    stabilitySec: 3,
    logic: "AND",
    conditions: [{ left: "price", op: ">", right: 90 }],
    channels: ["popup"],
    cooldownBars: 1,
    ...overrides,
  };
}

describe("resolveOperand", () => {
  it("so -> chinh no; price/atr -> ctx; <defId>.<output> -> snapshot", () => {
    const c = ctx({
      atr: 2.5,
      indicators: { "ema-cloud": { fast: 21, slow: 20 }, rsi: { value: 55, ma: 50 } },
    });
    expect(resolveOperand(42, c)).toBe(42);
    expect(resolveOperand("price", c)).toBe(100);
    expect(resolveOperand("atr", c)).toBe(2.5);
    expect(resolveOperand("ema-cloud.fast", c)).toBe(21);
    expect(resolveOperand("rsi.ma", c)).toBe(50);
  });

  it("ref la / thieu du lieu / gia tri null -> null", () => {
    const c = ctx({ indicators: { rsi: { value: null, ma: 50 } }, atr: null });
    expect(resolveOperand("khong-co", c)).toBeNull();
    expect(resolveOperand("rsi.value", c)).toBeNull();
    expect(resolveOperand("rsi.khong-co", c)).toBeNull();
    expect(resolveOperand("khong-co.value", c)).toBeNull();
    expect(resolveOperand("atr", c)).toBeNull();
    expect(resolveOperand(".value", c)).toBeNull();
    expect(resolveOperand("rsi.", c)).toBeNull();
  });
});

describe("evaluateRule — toan tu so sanh", () => {
  it.each([
    [">", 100, 90, true],
    [">", 90, 90, false],
    ["<", 100, 110, true],
    [">=", 100, 100, true],
    ["<=", 100, 100, true],
    ["==", 100, 100, true],
    ["==", 100, 101, false],
  ] as const)("price %s %s -> %s", (op, price, right, expected) => {
    const r = evaluateRule(rule({ conditions: [{ left: "price", op, right }] }), ctx({ price }));
    expect(r.met).toBe(expected);
    expect(r.kind).toBe(expected ? "conditions" : null);
  });

  it("gap null -> false (chi bao warmup, ref la)", () => {
    const r = evaluateRule(
      rule({ conditions: [{ left: "rsi.value", op: ">", right: 50 }] }),
      ctx({ indicators: { rsi: { value: null, ma: 50 } } }),
    );
    expect(r.met).toBe(false);
    expect(r.details[0]).toContain("null");
  });

  it("crossAbove: chi dung khi tick truoc <= va hien tai >", () => {
    const cond = { left: "rsi.value", op: "crossAbove" as const, right: "rsi.ma" };
    const met = evaluateRule(
      rule({ conditions: [cond] }),
      ctx({
        indicators: { rsi: { value: 55, ma: 50 } },
        prevIndicators: { rsi: { value: 48, ma: 50 } },
      }),
    );
    expect(met.met).toBe(true);
    // Da cat tu truoc (prev da >) thi khong phai cross moi
    const alreadyCrossed = evaluateRule(
      rule({ conditions: [cond] }),
      ctx({
        indicators: { rsi: { value: 56, ma: 50 } },
        prevIndicators: { rsi: { value: 52, ma: 50 } },
      }),
    );
    expect(alreadyCrossed.met).toBe(false);
    // Chua cat (hien tai van <=) thi false
    const notYet = evaluateRule(
      rule({ conditions: [cond] }),
      ctx({
        indicators: { rsi: { value: 49, ma: 50 } },
        prevIndicators: { rsi: { value: 48, ma: 50 } },
      }),
    );
    expect(notYet.met).toBe(false);
  });

  it("crossBelow doi xung, va false khi thieu prev", () => {
    const cond = { left: "rsi.value", op: "crossBelow" as const, right: "rsi.ma" };
    const met = evaluateRule(
      rule({ conditions: [cond] }),
      ctx({
        indicators: { rsi: { value: 45, ma: 50 } },
        prevIndicators: { rsi: { value: 52, ma: 50 } },
      }),
    );
    expect(met.met).toBe(true);
    const noPrev = evaluateRule(
      rule({ conditions: [cond] }),
      ctx({ indicators: { rsi: { value: 45, ma: 50 } }, prevIndicators: {} }),
    );
    expect(noPrev.met).toBe(false);
  });

  it("crossAbove giu trong nen: tick truoc da cat nhung nen dong truoc chua cat -> van met (3.2a)", () => {
    const cond = { left: "rsi.value", op: "crossAbove" as const, right: "rsi.ma" };
    // Tick truoc da o tren (52 > 50) nen duong tick khong con la cross moi,
    // nhung nen dong truoc van o duoi (48 <= 50) -> giao cat xay ra trong
    // nen nay va giu den hien tai.
    const held = evaluateRule(
      rule({ conditions: [cond] }),
      ctx({
        indicators: { rsi: { value: 56, ma: 50 } },
        prevIndicators: { rsi: { value: 52, ma: 50 } },
        prevCandleIndicators: { rsi: { value: 48, ma: 50 } },
      }),
    );
    expect(held.met).toBe(true);
    // Nen dong truoc da o tren -> giao cat khong phai cua nen nay.
    const oldCross = evaluateRule(
      rule({ conditions: [cond] }),
      ctx({
        indicators: { rsi: { value: 56, ma: 50 } },
        prevIndicators: { rsi: { value: 52, ma: 50 } },
        prevCandleIndicators: { rsi: { value: 52, ma: 50 } },
      }),
    );
    expect(oldCross.met).toBe(false);
    // Khong co nen truoc (nen dau tien) thi chi con duong tick.
    const noCandle = evaluateRule(
      rule({ conditions: [cond] }),
      ctx({
        indicators: { rsi: { value: 56, ma: 50 } },
        prevIndicators: { rsi: { value: 52, ma: 50 } },
      }),
    );
    expect(noCandle.met).toBe(false);
  });

  it("crossBelow giu trong nen doi xung; price dung prevCandlePrice", () => {
    const cond = { left: "rsi.value", op: "crossBelow" as const, right: "rsi.ma" };
    const held = evaluateRule(
      rule({ conditions: [cond] }),
      ctx({
        indicators: { rsi: { value: 45, ma: 50 } },
        prevIndicators: { rsi: { value: 48, ma: 50 } },
        prevCandleIndicators: { rsi: { value: 52, ma: 50 } },
      }),
    );
    expect(held.met).toBe(true);
    const oldCross = evaluateRule(
      rule({ conditions: [cond] }),
      ctx({
        indicators: { rsi: { value: 45, ma: 50 } },
        prevIndicators: { rsi: { value: 48, ma: 50 } },
        prevCandleIndicators: { rsi: { value: 48, ma: 50 } },
      }),
    );
    expect(oldCross.met).toBe(false);

    const priceCond = { left: "price", op: "crossAbove" as const, right: 100 };
    const priceHeld = evaluateRule(
      rule({ conditions: [priceCond] }),
      ctx({
        price: 101,
        prevPrice: 101,
        prevCandlePrice: 99,
      }),
    );
    expect(priceHeld.met).toBe(true);
  });

  it("enterZone: vao dai khi tick truoc ngoai dai, hien tai trong dai (k*ATR mac dinh 0.3)", () => {
    const cond = { left: "price", op: "enterZone" as const, right: 100 };
    // Dai [100-0.6, 100+0.6] voi ATR=2; prev 101 (ngoai) -> nay 100.5 (trong)
    const entered = evaluateRule(
      rule({ conditions: [cond] }),
      ctx({ price: 100.5, prevPrice: 101, atr: 2 }),
    );
    expect(entered.met).toBe(true);
    // Da o trong dai tu truoc thi khong phai "vao"
    const alreadyIn = evaluateRule(
      rule({ conditions: [cond] }),
      ctx({ price: 100.2, prevPrice: 100.1, atr: 2 }),
    );
    expect(alreadyIn.met).toBe(false);
    // Thieu ATR thi false
    const noAtr = evaluateRule(
      rule({ conditions: [cond] }),
      ctx({ price: 100.5, prevPrice: 101, atr: null }),
    );
    expect(noAtr.met).toBe(false);
  });

  it("exitZone nguoc lai enterZone; k lay tu rule.proximity.atrMult khi co", () => {
    const cond = { left: "price", op: "exitZone" as const, right: 100 };
    const exited = evaluateRule(
      rule({ conditions: [cond], proximity: { zone: "pivot.r1", atrMult: 1 } }),
      ctx({ price: 103, prevPrice: 100.5, atr: 2 }),
    );
    expect(exited.met).toBe(true); // dai ±2: prev trong, nay ngoai
    const stayed = evaluateRule(
      rule({ conditions: [cond], proximity: { zone: "pivot.r1", atrMult: 1 } }),
      ctx({ price: 101, prevPrice: 100.5, atr: 2 }),
    );
    expect(stayed.met).toBe(false); // ca hai deu trong dai ±2
  });
});

describe("evaluateRule — logic AND/OR, rule rong", () => {
  it("AND: tat ca dung moi met; OR: mot dung la met", () => {
    const conds = [
      { left: "price", op: ">" as const, right: 90 },
      { left: "rsi.value", op: ">" as const, right: 70 },
    ];
    const c = ctx({ indicators: { rsi: { value: 60, ma: 50 } } });
    expect(evaluateRule(rule({ logic: "AND", conditions: conds }), c).met).toBe(false);
    expect(evaluateRule(rule({ logic: "OR", conditions: conds }), c).met).toBe(true);
    const c2 = ctx({ indicators: { rsi: { value: 80, ma: 50 } } });
    expect(evaluateRule(rule({ logic: "AND", conditions: conds }), c2).met).toBe(true);
  });

  it("rule khong co dieu kien nao -> met=false, kind=null", () => {
    const r = evaluateRule(rule({ conditions: [] }), ctx());
    expect(r.met).toBe(false);
    expect(r.kind).toBeNull();
    expect(r.projected).toBe(false);
  });
});

describe("evaluateRule — proximity", () => {
  it("gia trong k*ATR cua zone -> met kind=proximity (OR voi dieu kien)", () => {
    const r = evaluateRule(
      rule({
        conditions: [{ left: "price", op: ">", right: 200 }],
        proximity: { zone: "pivot.r1", atrMult: 0.3 },
      }),
      ctx({
        price: 100.5,
        atr: 2,
        indicators: { pivot: { r1: 100, s1: 90 } },
      }),
    );
    expect(r.met).toBe(true);
    expect(r.kind).toBe("proximity");
  });

  it("gia xa zone hon k*ATR -> khong met; thieu ATR -> khong met", () => {
    const base = rule({
      conditions: [{ left: "price", op: ">", right: 200 }],
      proximity: { zone: "pivot.r1", atrMult: 0.3 },
    });
    const far = evaluateRule(base, ctx({ price: 102, atr: 2, indicators: { pivot: { r1: 100 } } }));
    expect(far.met).toBe(false);
    const noAtr = evaluateRule(
      base,
      ctx({ price: 100.1, atr: null, indicators: { pivot: { r1: 100 } } }),
    );
    expect(noAtr.met).toBe(false);
  });

  it("dieu kien dung thi kind=conditions (uu tien hon proximity)", () => {
    const r = evaluateRule(
      rule({
        conditions: [{ left: "price", op: ">", right: 90 }],
        proximity: { zone: "pivot.r1", atrMult: 0.3 },
      }),
      ctx({ price: 100.5, atr: 2, indicators: { pivot: { r1: 100 } } }),
    );
    expect(r.met).toBe(true);
    expect(r.kind).toBe("conditions");
  });
});

describe("evaluateRule — projected", () => {
  const projRule = rule({
    conditions: [{ left: "price", op: ">", right: 200 }],
    projected: { left: "ema-cloud.fast", right: "ema-cloud.slow", withinSec: 60 },
  });

  function projCtx(
    fast: number,
    slow: number,
    prevFast: number,
    prevSlow: number,
    nowMs = 10_000,
    prevNowMs: number | null = 9_000,
  ) {
    return ctx({
      indicators: { "ema-cloud": { fast, slow } },
      prevIndicators: { "ema-cloud": { fast: prevFast, slow: prevSlow } },
      nowMs,
      prevNowMs,
    });
  }

  it("gap thu hep nhanh, eta <= withinSec -> projected=true kind=projected, details co nhan do tin cay thap", () => {
    // gap -5 -> -1 trong 1s: toc do 4/s, eta 0.25s
    const r = evaluateRule(projRule, projCtx(19, 20, 15, 20));
    expect(r.met).toBe(true);
    expect(r.kind).toBe("projected");
    expect(r.projected).toBe(true);
    expect(r.details.some((d) => d.includes("Dự phóng — độ tin cậy thấp"))).toBe(true);
  });

  it("gap thu hep cham, eta > withinSec -> projected=false", () => {
    // gap -50 -> -49.9 trong 1s: toc do 0.1/s, eta 500s > 60s
    const r = evaluateRule(projRule, projCtx(-30, 20, -30.1, 20));
    expect(r.projected).toBe(false);
    expect(r.met).toBe(false);
    expect(r.kind).toBeNull();
  });

  it("gap mo rong (khong thu hep) -> projected=false", () => {
    const r = evaluateRule(projRule, projCtx(10, 20, 15, 20));
    expect(r.projected).toBe(false);
    expect(r.met).toBe(false);
  });

  it("gap doi dau (da cat nhau) -> projected=false", () => {
    const r = evaluateRule(projRule, projCtx(21, 20, 19, 20));
    expect(r.projected).toBe(false);
  });

  it("thieu prev (prevNowMs null / thieu gia tri) -> projected=false", () => {
    const r1 = evaluateRule(projRule, projCtx(19, 20, 15, 20, 10_000, null));
    expect(r1.projected).toBe(false);
    const r2 = evaluateRule(
      projRule,
      ctx({
        indicators: { "ema-cloud": { fast: 19, slow: 20 } },
        prevIndicators: {},
      }),
    );
    expect(r2.projected).toBe(false);
  });

  it("dieu kien dung thi kind=conditions du projected cung dat", () => {
    const r = evaluateRule(
      rule({
        conditions: [{ left: "price", op: ">", right: 90 }],
        projected: { left: "ema-cloud.fast", right: "ema-cloud.slow", withinSec: 60 },
      }),
      projCtx(19, 20, 15, 20),
    );
    expect(r.met).toBe(true);
    expect(r.kind).toBe("conditions");
    expect(r.projected).toBe(true);
  });
});
