import { describe, expect, it } from "vitest";
import { detectRegime, type RegimeInput } from "./index.js";

function input(overrides: Partial<RegimeInput> = {}): RegimeInput {
  return {
    close: 3000,
    ema50: 2990,
    ema200: 2980,
    adx14: 30,
    diPlus: 25,
    diMinus: 15,
    atrPercentile: 50,
    bollingerBandwidthPercentile: 40,
    spread: null,
    atr14: 5,
    ...overrides,
  };
}

describe("detectRegime — V11-4b §2 (TC-37)", () => {
  it("UPTREND: EMA50 > EMA200, close > EMA50, ADX >= 25, +DI > -DI", () => {
    const r = detectRegime(input());
    expect(r.regime).toBe("UPTREND");
    expect(r.confidence).toBe(60);
  });

  it("DOWNTREND doi xung UPTREND", () => {
    const r = detectRegime(
      input({ close: 2970, ema50: 2980, ema200: 2990, diPlus: 15, diMinus: 25 }),
    );
    expect(r.regime).toBe("DOWNTREND");
    expect(r.confidence).toBe(60);
  });

  it("RANGE: ADX < 20 va phan vi do rong Bollinger <= 50", () => {
    const r = detectRegime(input({ adx14: 15, bollingerBandwidthPercentile: 40 }));
    expect(r.regime).toBe("RANGE");
    expect(r.confidence).toBe(60);
  });

  it("UNCERTAIN: khong khop truong hop nao", () => {
    // ADX 22: khong du 25 cho trend, khong < 20 cho range.
    const r = detectRegime(input({ adx14: 22 }));
    expect(r.regime).toBe("UNCERTAIN");
    expect(r.confidence).toBeNull();
  });

  it("HIGH_VOLATILITY uu tien cao nhat: vua UPTREND vua ATR percentile >= 90 (TC-37)", () => {
    const r = detectRegime(input({ atrPercentile: 92 }));
    expect(r.regime).toBe("HIGH_VOLATILITY");
    expect(r.confidence).toBe(92);
  });

  it("HIGH_VOLATILITY bang spread/ATR > 0,15 khi co spread that", () => {
    const r = detectRegime(input({ spread: 1, atr14: 5, atrPercentile: 50 }));
    expect(r.regime).toBe("HIGH_VOLATILITY");
    // Kich bang spread (khong phai ATR) -> confidence 90.
    expect(r.confidence).toBe(90);
  });

  it("spread null (vang hien tai): HIGH_VOLATILITY chi xet phan vi ATR (D-23)", () => {
    const r = detectRegime(input({ spread: null, atrPercentile: 85 }));
    expect(r.regime).toBe("UPTREND");
  });

  it("spread/ATR = 0,15 dung nguong -> khong phai HIGH_VOLATILITY", () => {
    const r = detectRegime(input({ spread: 0.75, atr14: 5, atrPercentile: 50 }));
    expect(r.regime).toBe("UPTREND");
  });

  it("ADX 20 (T5) khong du cho regime trend (can 25) — khong nham nguong", () => {
    const r = detectRegime(input({ adx14: 20, bollingerBandwidthPercentile: 60 }));
    expect(r.regime).toBe("UNCERTAIN");
  });

  it("thieu input -> dieu kien khong dat, khong bia so (ve UNCERTAIN)", () => {
    const r = detectRegime(input({ ema50: null, ema200: null, adx14: null, atrPercentile: null }));
    expect(r.regime).toBe("UNCERTAIN");
  });

  it("RANGE can ca 2 dieu kien: ADX < 20 nhung BB percentile > 50 -> UNCERTAIN", () => {
    const r = detectRegime(input({ adx14: 15, bollingerBandwidthPercentile: 70 }));
    expect(r.regime).toBe("UNCERTAIN");
  });
});
