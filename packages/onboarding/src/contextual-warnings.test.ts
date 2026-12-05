import { describe, expect, it } from "vitest";
import { selectContextualWarnings } from "./contextual-warnings";
import type { ContextualWarningInput } from "./contextual-warnings";

function base(over: Partial<ContextualWarningInput> = {}): ContextualWarningInput {
  return {
    spreadAtrRatio: null,
    regimeEntry: null,
    sameDirectionOpenPositions: 0,
    dailyLossBlocked: false,
    dailyLossLimitPct: 0.02,
    drawdownBlocked: false,
    drawdownLimitPct: 0.1,
    resetAtMs: null,
    ...over,
  };
}

describe("contextual warnings §2.3", () => {
  it("khong co dieu kien -> khong hien gi", () => {
    expect(selectContextualWarnings(base())).toEqual([]);
  });

  it("spread/ATR > 1 -> hien spreadHigh; = 1 hoac thieu du lieu -> an", () => {
    expect(selectContextualWarnings(base({ spreadAtrRatio: 1.5 })).map((w) => w.kind)).toEqual([
      "spreadHigh",
    ]);
    expect(selectContextualWarnings(base({ spreadAtrRatio: 1 })).map((w) => w.kind)).toEqual([]);
    expect(selectContextualWarnings(base({ spreadAtrRatio: null })).map((w) => w.kind)).toEqual([]);
  });

  it("HIGH_VOLATILITY -> atrSpike; regime khac -> an", () => {
    expect(
      selectContextualWarnings(base({ regimeEntry: "HIGH_VOLATILITY" })).map((w) => w.kind),
    ).toEqual(["atrSpike"]);
    expect(selectContextualWarnings(base({ regimeEntry: "UPTREND" })).map((w) => w.kind)).toEqual(
      [],
    );
  });

  it("tu 2 vi the cung huong -> correlation; 1 vi the -> an", () => {
    expect(
      selectContextualWarnings(base({ sameDirectionOpenPositions: 2 })).map((w) => w.kind),
    ).toEqual(["correlation"]);
    expect(
      selectContextualWarnings(base({ sameDirectionOpenPositions: 1 })).map((w) => w.kind),
    ).toEqual([]);
  });

  it("cham gioi han lo ngay -> dailyLoss kem reset; cham drawdown -> drawdown khong reset", () => {
    const reset = Date.UTC(2026, 11, 10, 17, 0, 0);
    const w = selectContextualWarnings(
      base({ dailyLossBlocked: true, drawdownBlocked: true, resetAtMs: reset }),
    );
    expect(w.map((x) => x.kind)).toEqual(["dailyLoss", "drawdown"]);
    expect(w[0]?.limitPct).toBe(0.02);
    expect(w[0]?.resetAtMs).toBe(reset);
    expect(w[1]?.limitPct).toBe(0.1);
    expect(w[1]?.resetAtMs).toBe(null);
  });

  it("khong co kind 'news' — khong the render canh bao tin khi chua co nguon tin", () => {
    const kinds = selectContextualWarnings(
      base({
        spreadAtrRatio: 2,
        regimeEntry: "HIGH_VOLATILITY",
        sameDirectionOpenPositions: 3,
        dailyLossBlocked: true,
        drawdownBlocked: true,
      }),
    ).map((w) => w.kind);
    expect(kinds).not.toContain("news");
    expect(kinds).toEqual(["spreadHigh", "atrSpike", "correlation", "dailyLoss", "drawdown"]);
  });
});
