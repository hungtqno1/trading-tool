/**
 * License + phân quyền — ADM-HIDE (ADR-0059; LIC-HARD lát 1 ADR-0058;
 * GD7 ADR-0028).
 *
 * Nguyên tắc (giữ từ GD7):
 * - License hết hạn => rớt về Free. KHÔNG có grace period ngầm: nếu
 *   sau này R1/R3 quyết định có grace thì phải sửa tường minh ở đây
 *   + cập nhật ADR, không được "tự hiểu" là còn dùng được.
 * - ADM-HIDE (D-ADM-01, 10/12/2026): tài khoản Admin ĐÃ BỎ HẲN.
 *   Không còn khái niệm phiên Admin, không còn đường bypass cổng
 *   license: `canUse()` chỉ xét license. Mọi tính năng Pro/VIP đều
 *   cần license đã ký còn hạn. Dữ liệu cũ (cờ `isAdminTest`, cột
 *   `unlocked_by`) vẫn đọc được ở journal/store — xem D-ADM-04.
 * - `nowMs` luôn được truyền vào tường minh để test được (không đọc
 *   Date.now() ẩn trong logic phân quyền).
 *
 * MỚI Ở LÁT 1 (LIC-HARD):
 * - LicenseState thêm `source` ("local" | "signed"), `keyId` (kid),
 *   `machineHash`, `token` (license đã ký), `lastVerifiedAtMs`
 *   (giờ máy chủ ở lần kiểm tra thành công gần nhất — null ở lát 1,
 *   chưa có máy chủ), `lastSeenMs` (mốc local đơn điệu — D-LIC-09).
 * - Key v1 (source "local", plan != free) ĐÃ KHAI TỬ (LIC-02):
 *   normalizeLicense đưa về "expired"; canUse() báo lý do "key cũ…"
 *   thay vì lý do hết hạn thường.
 * - Chống chỉnh đồng hồ lát 1 (LIC-06, D-LIC-09): `lastSeenMs` là giờ
 *   lớn nhất từng thấy (do normalizeLicense đẩy lên đơn điệu). Đồng hồ
 *   local lùi dưới mốc → status "suspended": dừng Pro tới khi đồng hồ
 *   đúng lại (tự hồi phục, không cần kích hoạt lại). Không có "kiểm
 *   tra online" ở lát 1 nên không có nhánh bắt buộc kiểm tra — lát 2
 *   mới có (khi đó mốc là giờ máy chủ `lastVerifiedAtMs`).
 * - Grace 14 ngày (D-LIC-05) KHÔNG áp dụng ở lát 1: grace gắn với
 *   kiểm tra máy chủ (lát 2) — lát 1 không có "kiểm tra" để đo grace
 *   nên không tự bịa cơ chế grace offline (xem ADR-0058 § LIC-05).
 *   `lastVerifiedAtMs` chỉ là field chờ lát 2; license cũ 15 ngày
 *   không kiểm tra vẫn Pro ở lát 1 nếu chưa hết hạn và đồng hồ đúng.
 */

import {
  FEATURE_LABELS,
  PLAN_LABELS,
  planIncludes,
  requiredPlan,
  type FeatureId,
  type Plan,
} from "./plans.js";

/**
 * Trạng thái license đã lưu.
 * - source "local": license GD7 (key offline) — chỉ còn Free hợp lệ;
 *   mọi license "local" có plan != free đều đã khai tử (LIC-02).
 * - source "signed": license đã ký Ed25519 (LIC-HARD lát 1).
 * - token: license đã ký (chuỗi token) — chỉ có ở license "signed";
 *   key thô KHÔNG BAO GIỜ được lưu (như GD7).
 * - lastVerifiedAtMs: null ở lát 1 (chưa có kiểm tra máy chủ).
 * - lastSeenMs: mốc local đơn điệu (giờ lớn nhất từng thấy) — D-LIC-09.
 */
export interface LicenseState {
  plan: Plan;
  /** Epoch ms hết hạn; null = không hết hạn (chỉ gói Free mới có null). */
  expiresAtMs: number | null;
  status: "active" | "expired" | "none" | "suspended";
  source: "local" | "signed";
  /** kid của khóa đã ký license (null với license local/Free). */
  keyId: string | null;
  /** SHA-256 hex của mã máy license gắn vào (null với license local/Free). */
  machineHash: string | null;
  /** License đã ký (token) — null với license local/Free. */
  token: string | null;
  /** Giờ máy chủ ở lần kiểm tra thành công gần nhất (null ở lát 1). */
  lastVerifiedAtMs: number | null;
  /** Giờ lớn nhất từng thấy trên máy này (mốc chống chỉnh đồng hồ). */
  lastSeenMs: number | null;
}

/** License mặc định: chưa có license nào — dùng gói Free. */
export const NO_LICENSE: LicenseState = {
  plan: "free",
  expiresAtMs: null,
  status: "none",
  source: "local",
  keyId: null,
  machineHash: null,
  token: null,
  lastVerifiedAtMs: null,
  lastSeenMs: null,
} as const;

/**
 * Đồng hồ local có đang lùi lại so với mốc tin cậy không (LIC-06).
 * Chỉ áp dụng cho license đã ký còn hạn — license Free/local không có mốc.
 */
export function isClockTampered(license: LicenseState, nowMs: number): boolean {
  return (
    license.plan !== "free" &&
    license.source === "signed" &&
    license.lastSeenMs !== null &&
    nowMs < license.lastSeenMs
  );
}

/**
 * Chuẩn hóa license theo thời điểm hiện tại. Thứ tự:
 * 1. Free → giữ nguyên.
 * 2. License local có plan != free (key v1) → "expired" (khai tử, LIC-02);
 *    canUse() phân biệt bằng source để báo lý do "key cũ…".
 * 3. Đồng hồ lùi dưới mốc lastSeenMs → "suspended" (LIC-06); tự hồi
 *    phục khi đồng hồ đúng lại (không cần kích hoạt lại).
 * 4. Quá hạn → "expired" (giữ nguyên plan gốc để UI hiển thị
 *    "đã hết hạn" thay vì lặng lẽ mất dấu).
 * 5. Còn hạn → "active", đồng thời đẩy mốc lastSeenMs lên đơn điệu
 *    (max(lastSeenMs, nowMs)) — bên gọi có trách nhiệm lưu lại state
 *    đã chuẩn hóa để mốc được "neo" (desktop: refreshStoredLicense).
 */
export function normalizeLicense(license: LicenseState, nowMs: number): LicenseState {
  if (license.plan === "free") return license;
  if (license.source === "local") {
    return license.status === "expired" ? license : { ...license, status: "expired" };
  }
  if (isClockTampered(license, nowMs)) {
    return license.status === "suspended" ? license : { ...license, status: "suspended" };
  }
  if (license.expiresAtMs !== null && license.expiresAtMs <= nowMs) {
    return license.status === "expired" ? license : { ...license, status: "expired" };
  }
  const lastSeenMs = Math.max(license.lastSeenMs ?? nowMs, nowMs);
  if (license.status === "active" && license.lastSeenMs === lastSeenMs) return license;
  return { ...license, status: "active", lastSeenMs };
}

/** Gói có hiệu lực tại thời điểm nowMs (đã trừ license hết hạn/tạm dừng). */
export function effectivePlan(license: LicenseState, nowMs: number): Plan {
  const normalized = normalizeLicense(license, nowMs);
  if (
    normalized.status === "expired" ||
    normalized.status === "none" ||
    normalized.status === "suspended"
  ) {
    return "free";
  }
  return normalized.plan;
}

/** License có còn hiệu lực (Pro/VIP chưa hết hạn, đồng hồ đúng) không. */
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
 *
 * ADM-HIDE (D-ADM-01/05): không còn tham số session, không còn
 * đường bypass Admin — chỉ xét license. License Free / hết hạn /
 * tạm dừng đều bị khóa tính năng Pro/VIP.
 */
export function canUse(feature: FeatureId, license: LicenseState, nowMs: number): Entitlement {
  const required = requiredPlan(feature);
  const effective = effectivePlan(license, nowMs);
  const label = FEATURE_LABELS[feature];

  if (planIncludes(effective, feature)) {
    if (required === "free") {
      return {
        allowed: true,
        reason: "Tính năng miễn phí — có sẵn trong mọi gói.",
        effectivePlan: effective,
        requiredPlan: required,
      };
    }
    return {
      allowed: true,
      reason: `Đã bao gồm trong gói ${PLAN_LABELS[effective]}.`,
      effectivePlan: effective,
      requiredPlan: required,
    };
  }

  const normalized = normalizeLicense(license, nowMs);
  if (normalized.status === "suspended") {
    return {
      allowed: false,
      reason:
        "Đồng hồ máy bị lùi lại so với lần dùng trước — chỉnh đúng giờ rồi mở lại app. " +
        `Tính năng "${label}" cần gói ${PLAN_LABELS[required]}.`,
      effectivePlan: effective,
      requiredPlan: required,
    };
  }
  if (normalized.status === "expired" && normalized.expiresAtMs !== null) {
    // Key v1 (local) đã khai tử — báo đúng lý do, không báo "hết hạn".
    if (normalized.source === "local" && normalized.plan !== "free") {
      return {
        allowed: false,
        reason:
          "Key cũ không còn dùng được — liên hệ người bán để đổi key mới. " +
          `Tính năng "${label}" cần gói ${PLAN_LABELS[required]}.`,
        effectivePlan: effective,
        requiredPlan: required,
      };
    }
    return {
      allowed: false,
      reason:
        `License ${PLAN_LABELS[normalized.plan]} đã hết hạn ngày ` +
        `${formatExpiry(normalized.expiresAtMs)} — hiện dùng gói Free. ` +
        `Tính năng "${label}" cần gói ${PLAN_LABELS[required]}.`,
      effectivePlan: effective,
      requiredPlan: required,
    };
  }

  return {
    allowed: false,
    reason:
      `Tính năng "${label}" cần gói ${PLAN_LABELS[required]} — ` +
      `gói hiện tại: ${PLAN_LABELS[effective]}.`,
    effectivePlan: effective,
    requiredPlan: required,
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

/** Toàn bộ tính năng kèm trạng thái khóa/mở. */
export function featureStatusList(
  features: readonly FeatureId[],
  license: LicenseState,
  nowMs: number,
): FeatureStatus[] {
  return features.map((feature) => {
    const result = canUse(feature, license, nowMs);
    return {
      feature,
      label: FEATURE_LABELS[feature],
      requiredPlan: result.requiredPlan,
      allowed: result.allowed,
      reason: result.reason,
    };
  });
}
