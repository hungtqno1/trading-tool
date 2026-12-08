/**
 * License key ngắn — LIC-HARD lát 1 (ADR-0058, D-LIC-02).
 *
 * Key ngắn v2 CHỈ LÀ ĐỊNH DANH, không còn là bằng chứng:
 * - Định dạng: GP-EX-XXXX-XXXX-CCCC (Pro Execution) /
 *   GP-PF-XXXX-XXXX-CCCC (Pro Full) / GP-VIP-XXXX-XXXX-CCCC (VIP),
 *   8 ký tự serial ngẫu nhiên (base36) + 4 ký tự checksum giữ nguyên
 *   thuật toán `checksumOf` của GD7 (chỉ chống gõ sai).
 * - Quyền nằm trong LICENSE ĐÃ KÝ Ed25519 (signedLicense.ts). Key ngắn
 *   KHÔNG cấp quyền — `activateLicenseKey` luôn từ chối ở lát 1.
 * - Key v1 (GP-PRO-/GP-VIP-, checksum-only) NGỪNG HOẠT ĐỘNG ở lát 1
 *   (LIC-02): app vẫn nhận diện định dạng để báo đúng lý do
 *   "key cũ không còn dùng được — liên hệ người bán để đổi key mới",
 *   không cấp quyền. Chưa có key v1 nào lưu hành ngoài key test nên
 *   việc khai tử không ảnh hưởng khách thật (thiết kế §0.2).
 *   LƯU Ý: key v1 VIP có cùng định dạng GP-VIP- với key v2 nên không
 *   phân biệt được bằng định dạng — cả hai đều không cấp quyền (key v2
 *   cũng chỉ là mã định danh). Chỉ key GP-PRO- mới nhận diện riêng là
 *   "key cũ". Không có lỗ hổng: không key ngắn nào cấp quyền ở lát 1.
 * - Phát hành key ngắn chuyển sang scripts/licensing/issue-license.mjs;
 *   `issueOfflineLicenseKey` đã XÓA khỏi package này.
 *
 * Key thô KHÔNG được lưu bền (như GD7): kích hoạt xong chỉ giữ license
 * đã ký (token) + plan/hạn — xem licenseStore.ts.
 */

import type { LicenseState } from "./entitlement.js";
import { PLAN_LABELS, type Plan } from "./plans.js";

/** Lý do khi nhập key v1 (Phụ lục thiết kế: lic.oldKeyRetired). */
export const OLD_KEY_RETIRED_REASON =
  "Key cũ không còn dùng được — liên hệ người bán để đổi key mới." as const;

/** Lý do khi nhập key ngắn v2 để kích hoạt (key ngắn không cấp quyền). */
export const SHORT_KEY_NO_GRANT_REASON =
  "Key ngắn chỉ là mã định danh — kích hoạt bằng license đã ký mà người bán đã gửi (dán vào Cài đặt → Gói & License)." as const;

/** Bảng chữ cái dùng cho payload + checksum (base36 in hoa). */
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const CHECKSUM_MOD = 36 ** 4; // 1.679.616 — vừa đủ 4 ký tự base36

function checksumOf(payload8: string): string {
  let value = 0;
  for (let i = 0; i < payload8.length; i += 1) {
    const code = payload8.charCodeAt(i);
    value = (value + (i + 1) * code) % CHECKSUM_MOD;
  }
  let out = "";
  let rest = value;
  for (let i = 0; i < 4; i += 1) {
    out = ALPHABET[rest % 36] + out;
    rest = Math.floor(rest / 36);
  }
  return out;
}

/** Mã lý do key ngắn (để UI/test phân biệt, reason là câu chữ cho người dùng). */
export type ShortKeyCode =
  "empty" | "bad-checksum" | "bad-format" | "old-key-retired" | "short-key-no-grant";

/** Kết quả parse key: ok = đúng định dạng v2 + đúng checksum. */
export type ParsedLicenseKey =
  | { ok: true; plan: Exclude<Plan, "free">; key: string }
  | { ok: false; code: ShortKeyCode; reason: string; retired?: boolean };

const KEY_PATTERN_V2 = /^GP-(EX|PF|VIP)-([0-9A-Z]{4})-([0-9A-Z]{4})-([0-9A-Z]{4})$/;
const KEY_PATTERN_V1 = /^GP-(PRO|VIP)-([0-9A-Z]{4})-([0-9A-Z]{4})-([0-9A-Z]{4})$/;

/**
 * Kiểm tra một license key ngắn (đã trim + in hoa trước khi gọi).
 * - Key v2 hợp lệ → plan của key (chỉ để hiển thị/tra cứu — KHÔNG cấp quyền).
 * - Key v1 đúng định dạng + đúng checksum → từ chối với retired=true
 *   (LIC-02: key cũ không còn dùng được).
 * - Sai định dạng / sai checksum → từ chối với lý do chung.
 */
export function parseLicenseKey(rawKey: string): ParsedLicenseKey {
  const key = rawKey.trim().toUpperCase();
  if (key.length === 0) {
    return { ok: false, code: "empty", reason: "Chưa nhập license key." };
  }
  const matchV2 = KEY_PATTERN_V2.exec(key);
  if (matchV2 !== null) {
    const tag = matchV2[1] ?? "";
    const plan: Exclude<Plan, "free"> =
      tag === "EX" ? "pro-execution" : tag === "PF" ? "pro-full" : "vip";
    const payload8 = `${matchV2[2] ?? ""}${matchV2[3] ?? ""}`;
    const checksum = matchV2[4] ?? "";
    if (checksumOf(payload8) !== checksum) {
      return {
        ok: false,
        code: "bad-checksum",
        reason: "Key sai checksum — kiểm tra lại từng ký tự đã nhập.",
      };
    }
    return { ok: true, plan, key };
  }
  const matchV1 = KEY_PATTERN_V1.exec(key);
  if (matchV1 !== null) {
    const payload8 = `${matchV1[2] ?? ""}${matchV1[3] ?? ""}`;
    const checksum = matchV1[4] ?? "";
    if (checksumOf(payload8) === checksum) {
      // Key v1 checksum đúng — nhận diện để báo đúng lý do, không cấp quyền.
      return { ok: false, code: "old-key-retired", reason: OLD_KEY_RETIRED_REASON, retired: true };
    }
    return {
      ok: false,
      code: "bad-checksum",
      reason: "Key sai checksum — kiểm tra lại từng ký tự đã nhập.",
    };
  }
  return {
    ok: false,
    code: "bad-format",
    reason:
      "Key không đúng định dạng. Định dạng đúng: GP-EX-XXXX-XXXX-XXXX, GP-PF-XXXX-XXXX-XXXX hoặc GP-VIP-XXXX-XXXX-XXXX (X = chữ/số).",
  };
}

/** Kết quả kích hoạt key — lát 1 luôn thất bại (key ngắn không cấp quyền). */
export type ActivationResult =
  { ok: true; license: LicenseState } | { ok: false; code: ShortKeyCode; reason: string };

/**
 * Kích hoạt bằng key ngắn — LIC-HARD lát 1: KHÔNG còn cấp quyền từ
 * checksum (D-LIC-02). Hàm giữ lại để mọi nơi từng nhận key ngắn đều
 * báo đúng lý do thay vì lặng lẽ hỏng: key v1 → "key cũ…", key v2
 * hợp lệ → "key ngắn chỉ là mã định danh, dùng license đã ký".
 * Kích hoạt thật: activateSignedLicense() (signedLicense.ts).
 */
export function activateLicenseKey(rawKey: string): ActivationResult {
  const parsed = parseLicenseKey(rawKey);
  if (!parsed.ok) return { ok: false, code: parsed.code, reason: parsed.reason };
  return { ok: false, code: "short-key-no-grant", reason: SHORT_KEY_NO_GRANT_REASON };
}

/** Nhãn gói trong key (dùng khi hiển thị "key này mở gói Pro Execution"). */
export function planLabelOfKey(parsed: Extract<ParsedLicenseKey, { ok: true }>): string {
  return PLAN_LABELS[parsed.plan];
}
