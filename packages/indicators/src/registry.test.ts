import { describe, expect, it } from "vitest";
import {
  INDICATOR_REGISTRY,
  MAX_INDICATORS_PER_CHART,
  PRESET_TREND_MOMENTUM,
  getIndicator,
  listIndicatorsByGroup,
} from "./registry.js";

describe("Indicator registry — 15 chi bao chuan + 2 chi bao AI + 4 chi bao volume V11-2 (muc 7, FR-09)", () => {
  it("co dung 21 chi bao (17 cu + volume, obv, mfi, cmf), id duy nhat", () => {
    expect(INDICATOR_REGISTRY).toHaveLength(21);
    const ids = INDICATOR_REGISTRY.map((i) => i.id);
    expect(new Set(ids).size).toBe(21);
    expect(getIndicator("ai-trend")?.group).toBe("AI");
    expect(getIndicator("ai-score")?.group).toBe("AI");
  });

  it("V11-2: volume/obv/mfi/cmf thuoc nhom 'Khoi luong', dat pane; khong co roc (D-24)", () => {
    expect(
      listIndicatorsByGroup("Khối lượng")
        .map((i) => i.id)
        .sort(),
    ).toEqual(["cmf", "mfi", "obv", "volume"]);
    for (const id of ["volume", "obv", "mfi", "cmf"]) {
      expect(getIndicator(id)?.placement).toBe("pane");
    }
    expect(getIndicator("volume")?.defaults).toEqual({ period: 20 });
    expect(getIndicator("obv")?.defaults).toEqual({});
    expect(getIndicator("mfi")?.defaults).toEqual({ period: 14 });
    expect(getIndicator("cmf")?.defaults).toEqual({ period: 20 });
    expect(getIndicator("roc")).toBeUndefined();
  });

  it("V11-2: chi CMF danh dau khong kha dung; cac chi bao khac khong co ly do", () => {
    expect(getIndicator("cmf")?.unavailableReason).toContain("Không khả dụng");
    for (const ind of INDICATOR_REGISTRY) {
      if (ind.id !== "cmf") expect(ind.unavailableReason).toBeUndefined();
    }
  });

  it("placement hop le: overlay hoac pane; dung vi tri theo muc 7", () => {
    for (const ind of INDICATOR_REGISTRY) {
      expect(["overlay", "pane"]).toContain(ind.placement);
      expect(ind.warmup).toBeGreaterThan(0);
      expect(ind.outputs.length).toBeGreaterThan(0);
      expect(ind.name.length).toBeGreaterThan(0);
    }
    expect(getIndicator("sma")?.placement).toBe("overlay");
    expect(getIndicator("ema-cloud")?.placement).toBe("overlay");
    expect(getIndicator("rsi")?.placement).toBe("pane");
    expect(getIndicator("macd")?.placement).toBe("pane");
    expect(getIndicator("atr")?.placement).toBe("pane");
    expect(getIndicator("order-block")?.placement).toBe("overlay");
    expect(getIndicator("order-block")?.outputs[0]?.type).toBe("box");
  });

  it("tham so mac dinh dung chuan muc 7", () => {
    expect(getIndicator("sma")?.defaults).toEqual({ period: 20 });
    expect(getIndicator("ema")?.defaults).toEqual({ period: 21 });
    expect(getIndicator("ema-cloud")?.defaults).toEqual({ fast: 21, slow: 55 });
    expect(getIndicator("supertrend")?.defaults).toEqual({ atrPeriod: 10, multiplier: 3 });
    expect(getIndicator("bollinger")?.defaults).toEqual({ period: 20, stdDev: 2 });
    expect(getIndicator("rsi")?.defaults.period).toBe(14);
    expect(getIndicator("macd")?.defaults).toEqual({ fast: 12, slow: 26, signal: 9 });
    expect(getIndicator("stochastic")?.defaults.kPeriod).toBe(14);
    expect(getIndicator("adx")?.defaults.period).toBe(14);
    expect(getIndicator("psar")?.defaults).toEqual({ af: 0.02, step: 0.02, max: 0.2 });
  });

  it("loc theo nhom va preset mau", () => {
    expect(
      listIndicatorsByGroup("Động lượng")
        .map((i) => i.id)
        .sort(),
    ).toEqual(["macd", "rsi", "stochastic"]);
    expect(PRESET_TREND_MOMENTUM).toEqual(["ema-cloud", "supertrend", "order-block", "rsi", "adx"]);
    for (const id of PRESET_TREND_MOMENTUM) expect(getIndicator(id)).toBeDefined();
    expect(getIndicator("khong-ton-tai")).toBeUndefined();
  });

  it("gioi han 10 chi bao / bieu do (FR-10)", () => {
    expect(MAX_INDICATORS_PER_CHART).toBe(10);
  });
});
