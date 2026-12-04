/**
 * Gói + tính năng — GD7 Nền tảng Pro (ADR-0028, theo R3 §10).
 *
 * Feature key lấy theo bảng §10 của tài liệu kiến trúc R3
 * (workspace/goals/goldpulse-desktop/files/Kien-truc-GoldPulse-v2.0-Pro-VIP-R3.md).
 * R3 là BẢN NHÁP chờ phê duyệt — ma trận này theo đúng bảng §10;
 * điểm nào lệch khỏi R3 phải ghi ADR (xem ADR-0028 § Độ lệch).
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
 */

/** Các gói bán: Free = v1.0 hiện tại; Pro/VIP = v2.0. */
export type Plan = "free" | "pro" | "vip";

/** Nhãn tiếng Việt của từng gói. */
export const PLAN_LABELS: Readonly<Record<Plan, string>> = {
  free: "Free",
  pro: "Pro",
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
  "backtest.live": "Backtest thật: dữ liệu live 180 ngày + phí/trượt giá (GD10)", // D-64: cổng này = Pro Full ($18); Pro Execution không gồm — tách tầng ở GĐ1/Q2
  "backtest.optimizer": "Tối ưu tham số + walk-forward + Monte Carlo (GD10)",
  "scanner.realtime": "Scanner realtime (GD10; Pro ≤ 8 jobs, VIP không giới hạn)", // D-64: như backtest.live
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
 * Ma trận gói → tính năng. NGUỒN THẬT DUY NHẤT (theo R3 §10).
 * - free: chỉ tính năng v1.0 (3 key).
 * - pro: free + backtest.live/optimizer, scanner, journal, execution
 *   paper/live, sync.cloud. Lưu ý: execution.live được mở ở cổng
 *   LICENSE nhưng lệnh live thật còn phải qua cổng riêng: mở khóa live
 *   + RiskGate + xác nhận từng lệnh (R3 §6 D2, §7.4) — cổng license
 *   cho phép KHÔNG có nghĩa là được đặt lệnh live ngay (GD9).
 * - vip: pro + mobile.read, support.1-1.
 *
 * D-64 (R6, 04/12): "Pro" ở 2 cổng scanner.realtime + backtest.live = Pro Full ($18/tháng, $15 trả năm).
 * Pro Execution ($10) KHÔNG gồm Scanner (FR-29) và Backtest live (FR-32) — theo D-4.
 * plans.ts hiện chỉ có 3 tầng (free/pro/vip); tầng "pro" duy nhất đang gộp cả tính năng
 * Pro Execution (execution.paper/live) lẫn Pro Full (scanner/backtest.live/optimizer/sync.cloud).
 * Tách tầng pro-execution/pro-full trong code thuộc Q2, làm ở v2.0 GĐ1 (tích hợp thanh toán),
 * trước khi bán Pro lần đầu — KHÔNG tách ở V11-5 (chỉ ghi chú này).
 */
export const PLAN_FEATURES: Readonly<Record<Plan, readonly FeatureId[]>> = {
  free: ["chart.realtime", "alerts.two-tier", "backtest.demo"],
  pro: [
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
  if ((PLAN_FEATURES.pro as readonly FeatureId[]).includes(feature)) return "pro";
  return "vip";
}

/** Một tính năng có thuộc gói này không. */
export function planIncludes(plan: Plan, feature: FeatureId): boolean {
  return (PLAN_FEATURES[plan] as readonly FeatureId[]).includes(feature);
}
