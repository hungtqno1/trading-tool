/**
 * License key offline — GD7 (ADR-0028).
 *
 * Định dạng: GP-PRO-XXXX-XXXX-CCCC hoặc GP-VIP-XXXX-XXXX-CCCC
 * (X = ký tự 0-9A-Z, CCCC = checksum 4 ký tự tính từ 8 ký tự payload).
 *
 * GIỚI HẠN THẬT — đọc kỹ trước khi bán:
 * - Đây là key OFFLINE, chỉ kiểm tra định dạng + checksum, KHÔNG xác
 *   thực với server, KHÔNG chống làm giả (ai đọc được thuật toán trong
 *   ADR/code đều tự sinh được key). GD7 dùng nó làm chỗ cắm: UI kích
 *   hoạt, lưu plan/hạn, gating — để bước thanh toán + xác thực server
 *   (theo R1/R3) thay thế phần validate này mà không sửa call-site.
 * - Key KHÔNG mang hạn dùng trong chính nó; hạn được đặt lúc kích
 *   hoạt (mặc định 365 ngày) và lưu cùng LicenseState. Hết hạn thì
 *   entitlement rớt về Free (xem entitlement.ts).
 * - Key thô KHÔNG được lưu bền: app chỉ lưu plan + expiresAtMs
 *   (xem apps/desktop/src/licensing/licenseStore.ts).
 */

import type { LicenseState } from "./entitlement.js";
import { PLAN_LABELS, type Plan } from "./plans.js";

export const LICENSE_KEY_PREFIX = "GP" as const;

/** Thời hạn mặc định khi kích hoạt key: 365 ngày. */
export const DEFAULT_LICENSE_VALIDITY_MS = 365 * 24 * 60 * 60 * 1000;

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

/** Kết quả parse key: ok = hợp lệ (đúng định dạng + đúng checksum). */
export type ParsedLicenseKey =
  { ok: true; plan: Plan; key: string } | { ok: false; reason: string };

const KEY_PATTERN = /^GP-(PRO|VIP)-([0-9A-Z]{4})-([0-9A-Z]{4})-([0-9A-Z]{4})$/;

/**
 * Kiểm tra một license key (đã trim + in hoa trước khi gọi).
 * Trả về plan của key nếu hợp lệ, kèm lý do tiếng Việt nếu không.
 */
export function parseLicenseKey(rawKey: string): ParsedLicenseKey {
  const key = rawKey.trim().toUpperCase();
  if (key.length === 0) {
    return { ok: false, reason: "Chưa nhập license key." };
  }
  const match = KEY_PATTERN.exec(key);
  if (match === null) {
    return {
      ok: false,
      reason:
        "Key không đúng định dạng. Định dạng đúng: GP-PRO-XXXX-XXXX-XXXX hoặc GP-VIP-XXXX-XXXX-XXXX (X = chữ/số).",
    };
  }
  const plan = match[1] === "VIP" ? "vip" : "pro";
  const payload8 = `${match[2] ?? ""}${match[3] ?? ""}`;
  const checksum = match[4] ?? "";
  if (checksumOf(payload8) !== checksum) {
    return { ok: false, reason: "Key sai checksum — kiểm tra lại từng ký tự đã nhập." };
  }
  return { ok: true, plan, key };
}

/** Kết quả kích hoạt key. */
export type ActivationResult = { ok: true; license: LicenseState } | { ok: false; reason: string };

/**
 * Kích hoạt key thành LicenseState (plan + hạn). Không lưu bền ở đây —
 * app lưu qua LicenseStore. validityMs mặc định 365 ngày; truyền rõ
 * khi người bán phát hành key theo kỳ khác (1 tháng = 30 ngày...).
 */
export function activateLicenseKey(
  rawKey: string,
  nowMs: number,
  validityMs: number = DEFAULT_LICENSE_VALIDITY_MS,
): ActivationResult {
  const parsed = parseLicenseKey(rawKey);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };
  if (!Number.isFinite(validityMs) || validityMs <= 0) {
    return { ok: false, reason: "Thời hạn license không hợp lệ." };
  }
  return {
    ok: true,
    license: {
      plan: parsed.plan,
      expiresAtMs: nowMs + validityMs,
      status: "active",
      source: "local",
    },
  };
}

/**
 * Sinh key offline hợp lệ từ payload — CHỈ dùng phía NGƯỜI PHÁT HÀNH
 * (công cụ bán key, ngoài app) và trong test. Hàm này KHÔNG được gọi
 * từ UI kích hoạt của người dùng cuối: app chỉ validate key đã có.
 * Đặt tên rõ ràng để không ai lầm tưởng đây là "mua trong app".
 */
export function issueOfflineLicenseKey(plan: Exclude<Plan, "free">, payload8: string): string {
  const clean = payload8.trim().toUpperCase();
  if (!/^[0-9A-Z]{8}$/.test(clean)) {
    throw new Error("payload phải đúng 8 ký tự chữ/số (0-9A-Z).");
  }
  const tag = plan === "vip" ? "VIP" : "PRO";
  return `GP-${tag}-${clean.slice(0, 4)}-${clean.slice(4)}-${checksumOf(clean)}`;
}

/** Nhãn gói trong key (dùng khi hiển thị "key này mở gói Pro"). */
export function planLabelOfKey(parsed: Extract<ParsedLicenseKey, { ok: true }>): string {
  return PLAN_LABELS[parsed.plan];
}
