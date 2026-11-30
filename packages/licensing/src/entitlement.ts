/**
 * License + phiên + phân quyền — GD7 (ADR-0028, theo R3 §6 D2).
 *
 * Nguyên tắc:
 * - License hết hạn => rớt về Free. KHÔNG có grace period ngầm: nếu
 *   sau này R1/R3 quyết định có grace thì phải sửa tường minh ở đây
 *   + cập nhật ADR, không được "tự hiểu" là còn dùng được.
 *   (Lệch R3 §5.3: R3 yêu cầu grace 14 ngày khi mất mạng — GD7 lát
 *   cắt này chưa có verify server nên chưa có grace; xem ADR-0028.)
 * - Admin bypass cổng LICENSE/thanh toán, CÓ GHI AUDIT — nhưng KHÔNG
 *   bypass cổng an toàn/rủi ro (RiskPolicy, xác nhận lệnh live,
 *   kill switch, paper mặc định). RiskGate là cổng RIÊNG, admin vẫn
 *   phải qua (R3 §6 D2). Trong GD7 chưa có RiskGate (là việc GD8) —
 *   việc này được ghi rõ trong ADR-0028; không được hiểu "admin
 *   allowed ở canUse()" nghĩa là admin được đặt lệnh live tự do.
 * - `nowMs` luôn được truyền vào tường minh để test được (không đọc
 *   Date.now() ẩn trong logic phân quyền).
 */

import {
  FEATURE_LABELS,
  PLAN_LABELS,
  planIncludes,
  requiredPlan,
  type FeatureId,
  type Plan,
} from "./plans.js";
import { adminBypassEntry, type AdminAuditEntry, type AdminAuditLog } from "./audit.js";

/** Trạng thái license đã lưu (nguồn local — key offline GD7, xem key.ts). */
export interface LicenseState {
  plan: Plan;
  /** Epoch ms hết hạn; null = không hết hạn (chỉ gói Free mới có null). */
  expiresAtMs: number | null;
  status: "active" | "expired" | "none";
  source: "local";
}

/** License mặc định: chưa có license nào — dùng gói Free. */
export const NO_LICENSE: LicenseState = {
  plan: "free",
  expiresAtMs: null,
  status: "none",
  source: "local",
} as const;

/** Vai trò của phiên hiện tại. Admin = chủ máy (anh nguyễn). */
export type SessionRole = "admin" | "user";

/** Phiên làm việc: chỉ mang vai trò, không mang mật khẩu/token. */
export interface Session {
  role: SessionRole;
}

/** Phiên mặc định: người dùng thường. */
export const USER_SESSION: Session = { role: "user" } as const;

/** Phiên Admin: toàn quyền TÍNH NĂNG, không toàn quyền về rủi ro (R3 D2). */
export const ADMIN_SESSION: Session = { role: "admin" } as const;

export function isAdmin(session: Session): boolean {
  return session.role === "admin";
}

/**
 * Chuẩn hóa license theo thời điểm hiện tại: license Pro/VIP đã quá
 * hạn thì status thành "expired" (giữ nguyên plan gốc để UI hiển thị
 * "đã hết hạn" thay vì lặng lẽ mất dấu). License chưa hết hạn giữ nguyên.
 */
export function normalizeLicense(license: LicenseState, nowMs: number): LicenseState {
  if (license.plan !== "free" && license.expiresAtMs !== null && license.expiresAtMs <= nowMs) {
    return { ...license, status: "expired" };
  }
  return license;
}

/** Gói có hiệu lực tại thời điểm nowMs (đã trừ license hết hạn). */
export function effectivePlan(license: LicenseState, nowMs: number): Plan {
  const normalized = normalizeLicense(license, nowMs);
  if (normalized.status === "expired" || normalized.status === "none") return "free";
  return normalized.plan;
}

/** License có còn hiệu lực (Pro/VIP chưa hết hạn) không. */
export function isLicenseActive(license: LicenseState, nowMs: number): boolean {
  return effectivePlan(license, nowMs) !== "free";
}

/** Kết quả phân quyền — reason tiếng Việt, hiển thị trực tiếp ở UI. */
export interface Entitlement {
  allowed: boolean;
  reason: string;
  /** Gói đang có hiệu lực (sau khi trừ hết hạn). */
  effectivePlan: Plan;
  /** Gói thấp nhất cần có để dùng tính năng. */
  requiredPlan: Plan;
  /**
   * Mục audit khi Admin bypass cổng license (null với user thường và
   * với Admin dùng tính năng Free). Bên gọi có trách nhiệm ghi mục
   * này vào AdminAuditLog (xem audit.ts) — canUse() không tự ghi
   * vào store bền để giữ logic thuần, không side-effect ẩn.
   */
  audit: AdminAuditEntry | null;
}

function formatExpiry(expiresAtMs: number): string {
  return new Date(expiresAtMs).toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/**
 * API gating DUY NHẤT cho cổng license — mọi tính năng Pro/VIP đều
 * gọi hàm này (R3 §2 nguyên tắc 1). Đây KHÔNG phải cổng an toàn:
 * lệnh live thật còn phải qua RiskGate + mở khóa live + xác nhận
 * từng lệnh (GD8/GD9) — xem ADR-0028.
 * Thứ tự: Admin bypass (có audit) trước, rồi mới xét license.
 *
 * @param auditLog — nếu truyền vào, mục audit của lần bypass Admin
 *   sẽ được ghi ngay vào log đó; không truyền thì bên gọi tự ghi từ
 *   `result.audit`.
 */
export function canUse(
  feature: FeatureId,
  license: LicenseState,
  session: Session,
  nowMs: number,
  auditLog?: AdminAuditLog,
): Entitlement {
  const required = requiredPlan(feature);
  const effective = effectivePlan(license, nowMs);
  const label = FEATURE_LABELS[feature];

  if (isAdmin(session)) {
    const audit = adminBypassEntry(feature, nowMs);
    if (auditLog !== undefined) auditLog.record(audit);
    return {
      allowed: true,
      reason:
        "Tài khoản Admin — toàn quyền tính năng (bypass license), có ghi audit. " +
        "Không bypass cổng an toàn/rủi ro (RiskGate, GD8).",
      effectivePlan: effective,
      requiredPlan: required,
      audit,
    };
  }

  if (planIncludes(effective, feature)) {
    if (required === "free") {
      return {
        allowed: true,
        reason: "Tính năng miễn phí — có sẵn trong mọi gói.",
        effectivePlan: effective,
        requiredPlan: required,
        audit: null,
      };
    }
    return {
      allowed: true,
      reason: `Đã bao gồm trong gói ${PLAN_LABELS[effective]}.`,
      effectivePlan: effective,
      requiredPlan: required,
      audit: null,
    };
  }

  const normalized = normalizeLicense(license, nowMs);
  if (normalized.status === "expired" && normalized.expiresAtMs !== null) {
    return {
      allowed: false,
      reason:
        `License ${PLAN_LABELS[normalized.plan]} đã hết hạn ngày ` +
        `${formatExpiry(normalized.expiresAtMs)} — hiện dùng gói Free. ` +
        `Tính năng "${label}" cần gói ${PLAN_LABELS[required]}.`,
      effectivePlan: effective,
      requiredPlan: required,
      audit: null,
    };
  }

  return {
    allowed: false,
    reason:
      `Tính năng "${label}" cần gói ${PLAN_LABELS[required]} — ` +
      `gói hiện tại: ${PLAN_LABELS[effective]}.`,
    effectivePlan: effective,
    requiredPlan: required,
    audit: null,
  };
}

/** Một dòng trạng thái của một tính năng — dùng cho màn Gói & License. */
export interface FeatureStatus {
  feature: FeatureId;
  label: string;
  requiredPlan: Plan;
  allowed: boolean;
  reason: string;
}

/** Toàn bộ tính năng kèm trạng thái khóa/mở cho phiên hiện tại. */
export function featureStatusList(
  features: readonly FeatureId[],
  license: LicenseState,
  session: Session,
  nowMs: number,
): FeatureStatus[] {
  return features.map((feature) => {
    const result = canUse(feature, license, session, nowMs);
    return {
      feature,
      label: FEATURE_LABELS[feature],
      requiredPlan: result.requiredPlan,
      allowed: result.allowed,
      reason: result.reason,
    };
  });
}
