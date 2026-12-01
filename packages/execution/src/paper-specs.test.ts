import { describe, expect, it } from "vitest";
import { DEFAULT_PAPER_SPECS, estimateMargin, getPaperSpec } from "./paper-specs.js";

describe("DEFAULT_PAPER_SPECS — spec mo phong Paper (GD8)", () => {
  it("du 4 symbol mac dinh cua RiskPolicy", () => {
    for (const symbol of ["XAUUSD", "XAGUSD", "BTCUSDT", "ETHUSDT"]) {
      expect(DEFAULT_PAPER_SPECS[symbol]).toBeDefined();
      expect(DEFAULT_PAPER_SPECS[symbol]?.symbol).toBe(symbol);
    }
  });

  it("tickValue = tickSize x contractSize cho moi symbol (nhat quan noi bo)", () => {
    for (const spec of Object.values(DEFAULT_PAPER_SPECS)) {
      expect(spec.tickValue).toBeCloseTo(spec.tickSize * spec.contractSize, 10);
      expect(spec.volumeMin).toBeGreaterThan(0);
      expect(spec.volumeMax).toBeGreaterThanOrEqual(spec.volumeMin);
      expect(spec.volumeStep).toBeGreaterThan(0);
      expect(spec.tickSize).toBeGreaterThan(0);
      expect(spec.tickValue).toBeGreaterThan(0);
    }
  });

  it("XAUUSD dung vi du R3 §3.2: tick 0.01, tickValue $1, min 0.01, max 10", () => {
    const spec = DEFAULT_PAPER_SPECS["XAUUSD"];
    expect(spec).toMatchObject({
      tickSize: 0.01,
      tickValue: 1,
      volumeMin: 0.01,
      volumeMax: 10,
      volumeStep: 0.01,
      digits: 2,
      contractSize: 100,
    });
  });

  it("getPaperSpec tra ban sao (sua ban tra ve khong anh huong bang goc)", () => {
    const a = getPaperSpec("XAUUSD");
    expect(a).not.toBeNull();
    if (a !== null) a.volumeMax = 999;
    expect(DEFAULT_PAPER_SPECS["XAUUSD"]?.volumeMax).toBe(10);
  });

  it("getPaperSpec symbol la → null", () => {
    expect(getPaperSpec("EURUSD")).toBeNull();
    expect(getPaperSpec("")).toBeNull();
  });

  it("moi spec co don bay mo phong 100 (chi de uoc tinh ky quy, MT5-15P)", () => {
    for (const spec of Object.values(DEFAULT_PAPER_SPECS)) {
      expect(spec.leverage).toBe(100);
    }
  });
});

describe("estimateMargin — ky quy uoc tinh (MT5-15P)", () => {
  it("XAUUSD lot 0.06 x 100 oz x 3650 / 100 = 219 USD", () => {
    expect(estimateMargin(0.06, 100, 3650, 100)).toBeCloseTo(219, 6);
  });

  it("XAGUSD lot 1 x 5000 oz x 30 / 100 = 1500 USD", () => {
    expect(estimateMargin(1, 5000, 30, 100)).toBeCloseTo(1500, 6);
  });

  it("thieu/khong hop le bat ky dau vao nao -> null (dialog hien '—')", () => {
    expect(estimateMargin(null, 100, 3650, 100)).toBeNull();
    expect(estimateMargin(0, 100, 3650, 100)).toBeNull();
    expect(estimateMargin(-1, 100, 3650, 100)).toBeNull();
    expect(estimateMargin(0.06, 0, 3650, 100)).toBeNull();
    expect(estimateMargin(0.06, 100, 0, 100)).toBeNull();
    expect(estimateMargin(0.06, 100, 3650, undefined)).toBeNull();
    expect(estimateMargin(0.06, 100, 3650, 0)).toBeNull();
    expect(estimateMargin(Number.NaN, 100, 3650, 100)).toBeNull();
  });
});
