/**
 * Gói + tính năng — LIC-HARD lát 1 (ADR-0058, D-LIC-08 tách tầng D-64).
 *
 * Feature key lấy theo bảng §10 của tài liệu kiến trúc R3
 * (workspace/goals/goldpulse-desktop/files/Kien-truc-GoldPulse-v2.0-Pro-VIP-R3.md).
 *
 * Một hằng số duy nhất làm nguồn thật cho phân quyền: PLAN_FEATURES.
 * Mọi chỗ khác (UI, gate) đều đọc từ đây — không hard-code ma trận
 * ở từng call-site, để R3/R1 thêm tính năng/gói sau này chỉ sửa 1 chỗ.
 *
 * Tính năng v1.0 (biểu đồ realtime + 17 chỉ báo + cảnh báo 2 tầng +
 * backtest demo + preset + đa nguồn + cài đặt) thuộc gói Free — GD7
 * KHÔNG khóa thêm bất cứ thứ gì người dùng v1.0 đang dùng; chúng được
 * gom dưới 3 key Free của R3 §10 (chart.realtime, alerts.two-tier,
 * backtest.demo). Tính năng Pro/VIP là các tính năng TƯƠNG LAI
 * (GD8–GD11), chưa triển khai trong GD7; chúng chỉ tồn tại ở đây
 * dưới dạng "đã đặt tên + đã khóa với Free" để code nhóm sau gọi
 * canUse() mà không cần sửa lại gating.
 *
 * Chỉ báo AI (ai-trend / ai-score) KHÔNG có trong ma trận Pro: độ chính
 * xác dự báo hiện 40,7%, mục tiêu 80% chưa đạt — không bán AI cho tới
 * khi đạt mục tiêu (quyết định đã ghi ở MEMORY + ADR-0011 + R3 §18 Q8).
 *
 * Tách tầng (D-LIC-08, D-64): tầng `pro` cũ của GD7 đã XÓA (không giữ
 * alias — giữ alias là giữ đường lọt; key v1 đã khai tử nên không còn
 * gì dùng tầng `pro`). 12 feature key không đổi; chữ ký `canUse()`
 * không đổi; chỉ đổi ánh xạ tầng → tính năng.
 */

/** Các gói bán: Free = v1.0 hiện tại; Pro Execution / Pro Full / VIP = v2.0. */
export type Plan = "free" | "pro-execution" | "pro-full" | "vip";

/** Nhãn tiếng Việt của từng gói. */
export const PLAN_LABELS: Readonly<Record<Plan, string>> = {
  free: "Free",
  "pro-execution": "Pro Execution",
  "pro-full": "Pro Full",
  vip: "VIP",
} as const;

/**
 * Tính năng có thể phân quyền — feature key theo R3 §10.
 * Nhóm Free: tính năng v1.0, luôn mở với mọi gói.
 * Nhóm Pro/VIP: tính năng tương lai v2.0 (GD8–GD11), khóa với Free.
 */
export type FeatureId =
  | "chart.realtime"
  | "alerts.two-tier"
  | "backtest.demo"
  | "backtest.live"
  | "backtest.optimizer"
  | "scanner.realtime"
  | "journal.full"
  | "execution.paper"
  | "execution.live"
  | "sync.cloud"
  | "mobile.read"
  | "support.1-1";

/** Nhãn tiếng Việt của từng tính năng (hiển thị ở màn Gói & License). */
export const FEATURE_LABELS: Readonly<Record<FeatureId, string>> = {
  "chart.realtime": "Biểu đồ realtime + 17 chỉ báo + đa nguồn (v1.0)",
  "alerts.two-tier": "Cảnh báo 2 tầng (sớm + xác nhận) (v1.0)",
  "backtest.demo": "Backtest trên dữ liệu mẫu (v1.0, GD5)",
  "backtest.live": "Backtest thật: dữ liệu live 180 ngày + phí/trượt giá (GD10)",
  "backtest.optimizer": "Tối ưu tham số + walk-forward + Monte Carlo (GD10)",
  "scanner.realtime": "Scanner realtime (GD10; Pro Full ≤ 8 jobs, VIP không giới hạn)",
  "journal.full": "Nhật ký giao dịch + phân tích hiệu suất (GD8+)",
  "execution.paper": "Đặt lệnh Paper qua MT5 (GD8)",
  "execution.live": "Đặt lệnh Live qua MT5 — cần mở khóa live riêng (GD9)",
  "sync.cloud": "Đồng bộ cloud: rules/presets/journal/settings (GD11)",
  "mobile.read": "Mobile companion — đọc cảnh báo + journal (GD11)",
  "support.1-1": "Hỗ trợ 1-1 + xây quy tắc theo yêu cầu (VIP, quy trình)",
} as const;

/** Toàn bộ tính năng, theo thứ tự hiển thị ở màn Gói & License. */
export const ALL_FEATURES: readonly FeatureId[] = [
  "chart.realtime",
  "alerts.two-tier",
  "backtest.demo",
  "backtest.live",
  "backtest.optimizer",
  "scanner.realtime",
  "journal.full",
  "execution.paper",
  "execution.live",
  "sync.cloud",
  "mobile.read",
  "support.1-1",
] as const;

/**
 * Ma trận gói → tính năng. NGUỒN THẬT DUY NHẤT (theo R3 §10 + D-LIC-08).
 * - free: chỉ tính năng v1.0 (3 key).
 * - pro-execution: free + execution.paper, execution.live, journal.full
 *   (journal.full → Pro Execution — Founder chốt ở O-LIC-5: journal ghi
 *   lại lệnh mà execution tạo ra; trader paper không có journal thì
 *   không xem lại được lệnh).
 * - pro-full: pro-execution + backtest.live, backtest.optimizer,
 *   scanner.realtime, sync.cloud (D-64: "Pro" ở 2 cổng scanner.realtime
 *   + backtest.live = Pro Full $18/tháng; Pro Execution $10 KHÔNG gồm
 *   Scanner (FR-29) và Backtest live (FR-32)).
 * - vip: pro-full + mobile.read, support.1-1.
 * Lưu ý: execution.live được mở ở cổng LICENSE nhưng lệnh live thật còn
 * phải qua cổng riêng: mở khóa live + RiskGate + xác nhận từng lệnh
 * (R3 §6 D2, §7.4) — cổng license cho phép KHÔNG có nghĩa là được đặt
 * lệnh live ngay (GD9).
 */
export const PLAN_FEATURES: Readonly<Record<Plan, readonly FeatureId[]>> = {
  free: ["chart.realtime", "alerts.two-tier", "backtest.demo"],
  "pro-execution": [
    "chart.realtime",
    "alerts.two-tier",
    "backtest.demo",
    "journal.full",
    "execution.paper",
    "execution.live",
  ],
  "pro-full": [
    "chart.realtime",
    "alerts.two-tier",
    "backtest.demo",
    "backtest.live",
    "backtest.optimizer",
    "scanner.realtime",
    "journal.full",
    "execution.paper",
    "execution.live",
    "sync.cloud",
  ],
  vip: [
    "chart.realtime",
    "alerts.two-tier",
    "backtest.demo",
    "backtest.live",
    "backtest.optimizer",
    "scanner.realtime",
    "journal.full",
    "execution.paper",
    "execution.live",
    "sync.cloud",
    "mobile.read",
    "support.1-1",
  ],
} as const;

/** Gói thấp nhất được dùng một tính năng ("free" = mở với mọi gói). */
export function requiredPlan(feature: FeatureId): Plan {
  if ((PLAN_FEATURES.free as readonly FeatureId[]).includes(feature)) return "free";
  if ((PLAN_FEATURES["pro-execution"] as readonly FeatureId[]).includes(feature)) {
    return "pro-execution";
  }
  if ((PLAN_FEATURES["pro-full"] as readonly FeatureId[]).includes(feature)) return "pro-full";
  return "vip";
}

/** Một tính năng có thuộc gói này không. */
export function planIncludes(plan: Plan, feature: FeatureId): boolean {
  return (PLAN_FEATURES[plan] as readonly FeatureId[]).includes(feature);
}
