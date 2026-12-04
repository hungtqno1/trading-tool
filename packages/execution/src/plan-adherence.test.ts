import { describe, expect, it } from "vitest";
import {
  PLAN_ENTRY_TOLERANCE_PCT,
  checkFollowedPlan,
  type PlanAdherenceInput,
  type TradePlanLike,
} from "./plan-adherence.js";

/** Plan D-63 mau: entry 3650, SL 3645, TP1 3660, size 0,10 lot. */
function plan(overrides: Partial<TradePlanLike> = {}): TradePlanLike {
  return { entry: 3650, sl: 3645, tp1: 3660, size: 0.1, ...overrides };
}

function fill(overrides: Partial<PlanAdherenceInput> = {}): PlanAdherenceInput {
  return {
    fillPrice: 3650,
    stopLoss: 3645,
    takeProfit: 3660,
    volume: 0.1,
    volumeStep: 0.01,
    ...overrides,
  };
}

describe("checkFollowedPlan — V11-5 §8.3", () => {
  it("ca 3 dieu kien dung -> true, khong co ly do", () => {
    const out = checkFollowedPlan(plan(), fill());
    expect(out).toEqual({ followed: true, reasons: [] });
  });

  it("khong co plan (lenh tay) -> null (khong phai ket luan)", () => {
    expect(checkFollowedPlan(null, fill())).toBeNull();
    expect(checkFollowedPlan(undefined, fill())).toBeNull();
  });

  it("(a) gia khop lech 0,8% so voi plan -> false + ly do ghi ro % lech", () => {
    // 3650 x 0,8% = 29,2 -> fill 3679,2.
    const out = checkFollowedPlan(plan(), fill({ fillPrice: 3679.2 }));
    expect(out?.followed).toBe(false);
    expect(out?.reasons.join(" ")).toContain("0,8%");
  });

  it("(a) bien: lech dung 0,5% van duoc tinh la tuan thu", () => {
    expect(PLAN_ENTRY_TOLERANCE_PCT).toBe(0.005);
    const out = checkFollowedPlan(plan(), fill({ fillPrice: 3650 * 1.005 }));
    expect(out?.followed).toBe(true);
  });

  it("(b) SL dat lenh khac SL plan -> false", () => {
    const out = checkFollowedPlan(plan(), fill({ stopLoss: 3640 }));
    expect(out?.followed).toBe(false);
    expect(out?.reasons.join(" ")).toContain("SL");
  });

  it("(b) TP dat lenh khac TP1 plan -> false", () => {
    const out = checkFollowedPlan(plan(), fill({ takeProfit: 3670 }));
    expect(out?.followed).toBe(false);
    expect(out?.reasons.join(" ")).toContain("TP");
  });

  it("(b) khong dat SL/TP -> false", () => {
    expect(checkFollowedPlan(plan(), fill({ stopLoss: null }))?.followed).toBe(false);
    expect(checkFollowedPlan(plan(), fill({ takeProfit: null }))?.followed).toBe(false);
  });

  it("(c) volume khac size plan -> false", () => {
    const out = checkFollowedPlan(plan(), fill({ volume: 0.09 }));
    expect(out?.followed).toBe(false);
    expect(out?.reasons.join(" ")).toContain("khối lượng");
  });

  it("(c) volume lech do lam tron (0,1000000001 vs 0,1) van duoc tinh la khop", () => {
    const out = checkFollowedPlan(plan(), fill({ volume: 0.1000000001 }));
    expect(out?.followed).toBe(true);
  });

  it("plan thieu size (SPEC_MISSING) -> false + ly do (khong doi chieu duoc khoi luong)", () => {
    const out = checkFollowedPlan(plan({ size: null }), fill());
    expect(out?.followed).toBe(false);
    expect(out?.reasons.join(" ")).toContain("SPEC_MISSING");
  });

  it("nhieu loi cung luc -> liet ke het cac ly do", () => {
    const out = checkFollowedPlan(
      plan(),
      fill({ fillPrice: 3679.2, stopLoss: 3640, volume: 0.09 }),
    );
    expect(out?.followed).toBe(false);
    expect(out?.reasons.length).toBe(3);
  });
});
