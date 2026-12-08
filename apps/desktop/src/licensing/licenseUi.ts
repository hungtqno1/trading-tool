/**
 * Chuỗi hiển thị cho màn Gói & License — LIC-HARD lát 1 (ADR-0058; GD7 ADR-0028).
 * Logic thuần (không React): định dạng plan/hạn thành tiếng Việt để
 * SettingsModal render. Không chứa key/token.
 */

import {
  PLAN_LABELS,
  effectivePlan,
  normalizeLicense,
  type LicenseState,
  type Session,
} from "@goldpulse/licensing";

/** "Gói Pro Execution — hết hạn 30/11/2027" / "Gói Free" / "Chưa có license — gói Free". */
export function formatLicenseSummary(license: LicenseState, nowMs: number): string {
  const normalized = normalizeLicense(license, nowMs);
  const plan = PLAN_LABELS[effectivePlan(license, nowMs)];
  if (normalized.status === "none") return "Chưa có license — đang dùng gói Free.";
  // Key v1 đã khai tử (LIC-02): báo đúng lý do thay vì "hết hạn".
  if (
    normalized.status === "expired" &&
    normalized.source === "local" &&
    normalized.plan !== "free"
  ) {
    return "Key cũ không còn dùng được — liên hệ người bán để đổi key mới.";
  }
  if (normalized.status === "suspended") {
    return "Đồng hồ máy bị lùi lại — chỉnh đúng giờ rồi mở lại app.";
  }
  if (normalized.status === "expired" && normalized.expiresAtMs !== null) {
    const date = new Date(normalized.expiresAtMs).toLocaleDateString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    return (
      `License ${PLAN_LABELS[normalized.plan]} đã hết hạn ngày ${date} — ` + `đang dùng gói Free.`
    );
  }
  if (normalized.expiresAtMs !== null) {
    const date = new Date(normalized.expiresAtMs).toLocaleDateString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    return `Gói ${plan} — hết hạn ${date}.`;
  }
  return `Gói ${plan}.`;
}

/** Ghi chú Admin hiển thị ở màn Gói & License. */
export function adminNote(session: Session): string {
  if (session.role === "admin") {
    return (
      "ADMIN — toàn quyền tính năng (bypass license, có ghi audit), " +
      "không bypass cổng an toàn/rủi ro (RiskGate, GD8). Đây là tài khoản " +
      "local của chủ máy, chưa phải hệ thống đăng nhập server (xem ADR-0028)."
    );
  }
  return (
    "Tài khoản thường: tính năng Pro/VIP bị khóa theo license. " +
    "Chủ máy bật tài khoản Admin để thử toàn bộ tính năng."
  );
}
