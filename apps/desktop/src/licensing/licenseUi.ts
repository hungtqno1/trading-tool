/**
 * Chuỗi hiển thị cho màn Gói & License — LIC-HARD lát 1 (ADR-0058; GD7 ADR-0028).
 * Logic thuần (không React): định dạng plan/hạn thành chuỗi theo ngôn ngữ
 * để SettingsModal render. Không chứa key/token.
 *
 * Quy ước i18n (R5 §4A): mọi chuỗi hiển thị đều tra STRINGS[lang], có
 * fallback là chuỗi tiếng Việt gốc khi key thiếu — không hardcode tiếng
 * Việt ở đường hiển thị. Package @goldpulse/licensing chỉ trả `reason`
 * tiếng Việt làm fallback (không bao giờ hiển thị trực tiếp ở EN);
 * UI phân biệt lý do bằng `code` (VerifyCode/ShortKeyCode).
 */

import {
  PLAN_LABELS,
  effectivePlan,
  normalizeLicense,
  type ActivationResult,
  type LicenseState,
  type Session,
  type SignedActivationResult,
  type VerifyCode,
} from "@goldpulse/licensing";
import { STRINGS } from "../i18n.js";
import type { Language } from "../store.js";

/**
 * Ngày hết hạn theo ngôn ngữ hiển thị (tiền lệ formatSampleDate, TPO).
 * vi: dd/mm/yyyy ("30/12/2026"). en: Intl en-GB "30 Dec 2026" — ngày
 * <= 12 không đọc ngược được ("30/12/2026" đọc thành 12 tháng 30 ở Mỹ).
 */
export function formatLicenseDate(ms: number, lang: Language): string {
  if (lang === "en") {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(ms));
  }
  const d = new Date(ms);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}

function lic(lang: Language, key: string, fallback: string): string {
  return STRINGS[lang][key] ?? fallback;
}

/** "Gói Pro Execution — hết hạn 30/11/2027" / "Gói Free" / "Chưa có license — gói Free". */
export function formatLicenseSummary(
  license: LicenseState,
  nowMs: number,
  lang: Language = "vi",
): string {
  const normalized = normalizeLicense(license, nowMs);
  const plan = PLAN_LABELS[effectivePlan(license, nowMs)];
  if (normalized.status === "none") {
    return lic(lang, "lic.noLicense", "Chưa có license — đang dùng gói Free.");
  }
  // Key v1 đã khai tử (LIC-02): báo đúng lý do thay vì "hết hạn".
  // Câu chữ theo key i18n lic.oldKeyRetired (Phụ lục thiết kế, O-LIC-8).
  if (
    normalized.status === "expired" &&
    normalized.source === "local" &&
    normalized.plan !== "free"
  ) {
    return (
      STRINGS[lang]["lic.oldKeyRetired"] ??
      "Key cũ không còn dùng được — liên hệ người bán để đổi key mới."
    );
  }
  if (normalized.status === "suspended") {
    return lic(
      lang,
      "lic.clockTampered",
      "Đồng hồ máy bị lùi lại — chỉnh đúng giờ rồi mở lại app.",
    );
  }
  if (normalized.status === "expired" && normalized.expiresAtMs !== null) {
    const date = formatLicenseDate(normalized.expiresAtMs, lang);
    return lic(
      lang,
      "lic.licenseExpired",
      `License ${PLAN_LABELS[normalized.plan]} đã hết hạn ngày ${date} — đang dùng gói Free.`,
    )
      .replace("{plan}", PLAN_LABELS[normalized.plan])
      .replace("{date}", date);
  }
  if (normalized.expiresAtMs !== null) {
    const date = formatLicenseDate(normalized.expiresAtMs, lang);
    return lic(lang, "lic.planExpires", `Gói ${plan} — hết hạn ${date}.`)
      .replace("{plan}", plan)
      .replace("{date}", date);
  }
  return lic(lang, "lic.planActive", `Gói ${plan}.`).replace("{plan}", plan);
}

/** Map mã lỗi verify license đã ký → câu chữ theo ngôn ngữ (1 key/mã). */
export function formatVerifyMessage(
  result: Extract<SignedActivationResult, { ok: false }>,
  lang: Language,
): string {
  const code: VerifyCode = result.code;
  switch (code) {
    case "bad-format":
      return lic(lang, "lic.verifyBadFormat", result.reason);
    case "unknown-kid":
      return lic(lang, "lic.verifyUnknownKid", result.reason);
    case "placeholder-key":
      return lic(lang, "lic.verifyPlaceholderKey", result.reason);
    case "bad-signature":
      return lic(lang, "lic.verifyBadSignature", result.reason);
    case "expired": {
      if (result.expiresAtMs === undefined) return result.reason;
      const date = formatLicenseDate(result.expiresAtMs, lang);
      return lic(lang, "lic.verifyExpired", result.reason).replace("{date}", date);
    }
    case "machine-mismatch":
      return lic(lang, "lic.machineMismatch", result.reason);
    case "machine-unreadable":
      return lic(lang, "lic.machineUnreadable", result.reason);
    case "crypto-unavailable":
      return lic(lang, "lic.verifyCryptoUnavailable", result.reason);
    default:
      return result.reason;
  }
}

/** Map mã lỗi key ngắn GP- → câu chữ theo ngôn ngữ (1 key/mã). */
export function formatShortKeyMessage(
  result: Extract<ActivationResult, { ok: false }>,
  lang: Language,
): string {
  switch (result.code) {
    case "empty":
      return lic(lang, "lic.keyEmpty", result.reason);
    case "bad-checksum":
      return lic(lang, "lic.keyBadChecksum", result.reason);
    case "bad-format":
      return lic(lang, "lic.keyBadFormat", result.reason);
    case "old-key-retired":
      return lic(lang, "lic.oldKeyRetired", result.reason);
    case "short-key-no-grant":
      return lic(lang, "lic.shortKeyNoGrant", result.reason);
    default:
      return result.reason;
  }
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
