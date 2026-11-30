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

/** Pro thêm (R3 §10): backtest thật + optimizer, scanner, journal, execution, sync. */
const PRO_ONLY: readonly FeatureId[] = [
  "backtest.live",
  "backtest.optimizer",
  "scanner.realtime",
  "journal.full",
  "execution.paper",
  "execution.live",
  "sync.cloud",
];

/** VIP thêm (R3 §10): mobile đọc + hỗ trợ 1-1. */
const VIP_ONLY: readonly FeatureId[] = ["mobile.read", "support.1-1"];

describe("PLAN_FEATURES — ma trận gói → tính năng (R3 §10, nguồn thật duy nhất)", () => {
  it("Free chỉ gồm đúng 3 key v1.0, không khóa thêm gì của v1.0", () => {
    expect([...PLAN_FEATURES.free].sort()).toEqual([...FREE_FEATURES].sort());
  });

  it("Pro = Free + nhóm Pro (không có mobile/support 1-1)", () => {
    expect([...PLAN_FEATURES.pro].sort()).toEqual([...FREE_FEATURES, ...PRO_ONLY].sort());
    for (const f of VIP_ONLY) expect(PLAN_FEATURES.pro).not.toContain(f);
  });

  it("VIP = Pro + mobile.read + support.1-1", () => {
    expect([...PLAN_FEATURES.vip].sort()).toEqual(
      [...FREE_FEATURES, ...PRO_ONLY, ...VIP_ONLY].sort(),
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
      ...PLAN_FEATURES.pro,
      ...PLAN_FEATURES.vip,
    ]);
    expect([...all].sort()).toEqual([...ALL_FEATURES].sort());
  });

  it("AI không nằm trong ma trận Pro/VIP (chưa đạt mục tiêu 80%)", () => {
    const text = JSON.stringify(PLAN_FEATURES) + JSON.stringify(FEATURE_LABELS);
    expect(text).not.toMatch(/ai-trend|ai-score/i);
  });

  it("requiredPlan: Free → free, nhóm Pro → pro, nhóm VIP → vip", () => {
    for (const f of FREE_FEATURES) expect(requiredPlan(f)).toBe("free");
    for (const f of PRO_ONLY) expect(requiredPlan(f)).toBe("pro");
    for (const f of VIP_ONLY) expect(requiredPlan(f)).toBe("vip");
  });

  it("planIncludes khớp ma trận cho mọi gói × mọi tính năng", () => {
    const plans: Plan[] = ["free", "pro", "vip"];
    for (const plan of plans) {
      for (const f of ALL_FEATURES) {
        expect(planIncludes(plan, f)).toBe(PLAN_FEATURES[plan].includes(f));
      }
    }
  });
});
