import { describe, expect, it } from "vitest";
import { DEFAULT_PAPER_SPECS, getPaperSpec } from "./paper-specs.js";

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
});
