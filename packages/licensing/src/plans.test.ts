/**
 * Test ma trận gói → tính năng — LIC-HARD lát 1 (D-LIC-08 tách tầng D-64).
 *
 * ĐỔI KỲ VỌNG SO VỚI GD7 (ghi rõ — không lặng lẽ sửa test):
 * - Tầng `pro` đã XÓA (không giữ alias); thay bằng `pro-execution` và
 *   `pro-full`. 12 feature key không đổi; chỉ đổi ánh xạ tầng → tính năng.
 * - Pro Execution = Free + execution.paper, execution.live, journal.full
 *   (journal.full → Pro Execution — Founder chốt O-LIC-5).
 * - Pro Full = Pro Execution + backtest.live, backtest.optimizer,
 *   scanner.realtime, sync.cloud.
 * - VIP = Pro Full + mobile.read, support.1-1.
 */
import { describe, expect, it } from "vitest";
import {
  ALL_FEATURES,
  FEATURE_LABELS,
  PLAN_FEATURES,
  planIncludes,
  requiredPlan,
  type FeatureId,
  type Plan,
} from "./plans.js";

/** Free theo R3 §10: 3 key bao phủ toàn bộ v1.0. */
const FREE_FEATURES: readonly FeatureId[] = ["chart.realtime", "alerts.two-tier", "backtest.demo"];

/** Pro Execution thêm (D-LIC-08): execution paper/live + journal. */
const EX_ONLY: readonly FeatureId[] = ["execution.paper", "execution.live", "journal.full"];

/** Pro Full thêm (D-LIC-08, D-64): backtest thật + optimizer, scanner, sync. */
const PF_ONLY: readonly FeatureId[] = [
  "backtest.live",
  "backtest.optimizer",
  "scanner.realtime",
  "sync.cloud",
];

/** VIP thêm (R3 §10): mobile đọc + hỗ trợ 1-1. */
const VIP_ONLY: readonly FeatureId[] = ["mobile.read", "support.1-1"];

describe("PLAN_FEATURES — ma trận gói → tính năng (R3 §10 + D-LIC-08)", () => {
  it("Free chỉ gồm đúng 3 key v1.0, không khóa thêm gì của v1.0", () => {
    expect([...PLAN_FEATURES.free].sort()).toEqual([...FREE_FEATURES].sort());
  });

  it("LIC-07: Pro Execution = Free + execution.paper/live + journal.full (không có scanner/backtest/sync)", () => {
    expect([...PLAN_FEATURES["pro-execution"]].sort()).toEqual(
      [...FREE_FEATURES, ...EX_ONLY].sort(),
    );
    for (const f of [...PF_ONLY, ...VIP_ONLY]) {
      expect(PLAN_FEATURES["pro-execution"]).not.toContain(f);
    }
  });

  it("LIC-07: Pro Full = Pro Execution + backtest.live/optimizer + scanner.realtime + sync.cloud", () => {
    expect([...PLAN_FEATURES["pro-full"]].sort()).toEqual(
      [...FREE_FEATURES, ...EX_ONLY, ...PF_ONLY].sort(),
    );
    for (const f of VIP_ONLY) expect(PLAN_FEATURES["pro-full"]).not.toContain(f);
  });

  it("VIP = Pro Full + mobile.read + support.1-1", () => {
    expect([...PLAN_FEATURES.vip].sort()).toEqual(
      [...FREE_FEATURES, ...EX_ONLY, ...PF_ONLY, ...VIP_ONLY].sort(),
    );
  });

  it("đúng 12 feature key R3 §10, mọi tính năng đều có nhãn tiếng Việt", () => {
    expect(ALL_FEATURES).toHaveLength(12);
    const ids = new Set<FeatureId>(ALL_FEATURES);
    expect(ids.size).toBe(ALL_FEATURES.length);
    for (const f of ALL_FEATURES) {
      expect(FEATURE_LABELS[f].length).toBeGreaterThan(0);
    }
    const all = new Set<FeatureId>([
      ...PLAN_FEATURES.free,
      ...PLAN_FEATURES["pro-execution"],
      ...PLAN_FEATURES["pro-full"],
      ...PLAN_FEATURES.vip,
    ]);
    expect([...all].sort()).toEqual([...ALL_FEATURES].sort());
  });

  it("AI không nằm trong ma trận Pro/VIP (chưa đạt mục tiêu 80%)", () => {
    const text = JSON.stringify(PLAN_FEATURES) + JSON.stringify(FEATURE_LABELS);
    expect(text).not.toMatch(/ai-trend|ai-score/i);
  });

  it("requiredPlan: Free → free, nhóm Execution → pro-execution, nhóm Full → pro-full, nhóm VIP → vip", () => {
    for (const f of FREE_FEATURES) expect(requiredPlan(f)).toBe("free");
    for (const f of EX_ONLY) expect(requiredPlan(f)).toBe("pro-execution");
    for (const f of PF_ONLY) expect(requiredPlan(f)).toBe("pro-full");
    for (const f of VIP_ONLY) expect(requiredPlan(f)).toBe("vip");
  });

  it("planIncludes khớp ma trận cho mọi gói × mọi tính năng", () => {
    const plans: Plan[] = ["free", "pro-execution", "pro-full", "vip"];
    for (const plan of plans) {
      for (const f of ALL_FEATURES) {
        expect(planIncludes(plan, f)).toBe(PLAN_FEATURES[plan].includes(f));
      }
    }
  });
});
