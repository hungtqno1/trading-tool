/**
 * Store license — ADM-HIDE (ADR-0059; LIC-HARD lát 1 ADR-0058; GD7 ADR-0028).
 *
 * Logic pure KHÔNG tự đọc localStorage/file: nơi lưu được inject qua
 * interface LicenseStore. App desktop nối localStorage
 * (apps/desktop/src/licensing/licenseStore.ts); test dùng store bộ nhớ
 * ở đây. Key thô KHÔNG bao giờ qua store này — chỉ lưu LicenseState
 * (license đã ký + plan/hạn).
 *
 * ADM-HIDE (D-ADM-01/05): khái niệm phiên Admin đã bỏ hẳn — không còn
 * SessionStore / readSession / setAdminRole. Máy nâng cấp từ bản cũ
 * còn sót key `goldpulse.session.v1` trong localStorage thì desktop
 * xóa ở lần chạy đầu tiên (migrateLegacyAdminSession, có test).
 *
 * readLicense() là biên phòng vệ: dữ liệu hỏng/thiếu/không đúng dạng
 * → NO_LICENSE (Free), không crash. License "local" có plan != free
 * (key v1 GD7) bị loại ở đây (LIC-02 — đã khai tử); license "signed"
 * thiếu token cũng bị loại (không verify được thì không cấp quyền).
 */

import { NO_LICENSE, type LicenseState } from "./entitlement.js";

/** Nơi lưu license (app tự cài đặt: localStorage/file/SQLite...). */
export interface LicenseStore {
  load(): LicenseState | null;
  save(license: LicenseState): void;
  clear(): void;
}

/** Store license trong bộ nhớ — dùng cho test + fallback khi không ghi được. */
export function createMemoryLicenseStore(initial: LicenseState | null = null): LicenseStore {
  let current: LicenseState | null = initial;
  return {
    load(): LicenseState | null {
      return current;
    },
    save(license: LicenseState): void {
      current = { ...license };
    },
    clear(): void {
      current = null;
    },
  };
}

/**
 * Đọc license đã lưu; dữ liệu hỏng/thiếu thì về NO_LICENSE (Free).
 * Dữ liệu hỏng được coi là "không có license" chứ không crash app.
 * License "local" có plan != free (key v1) bị loại (LIC-02); license
 * "signed" thiếu token bị loại (không verify được thì không cấp quyền).
 * Field mới thiếu ở dữ liệu cũ được bù null (tương thích đọc).
 */
export function readLicense(store: LicenseStore): LicenseState {
  try {
    const loaded = store.load();
    if (loaded === null) return NO_LICENSE;
    if (
      loaded.plan !== "free" &&
      loaded.plan !== "pro-execution" &&
      loaded.plan !== "pro-full" &&
      loaded.plan !== "vip"
    ) {
      return NO_LICENSE;
    }
    if (
      loaded.status !== "active" &&
      loaded.status !== "expired" &&
      loaded.status !== "none" &&
      loaded.status !== "suspended"
    ) {
      return NO_LICENSE;
    }
    if (loaded.expiresAtMs !== null && !Number.isFinite(loaded.expiresAtMs)) {
      return NO_LICENSE;
    }
    if (loaded.source !== "local" && loaded.source !== "signed") {
      return NO_LICENSE;
    }
    // Key v1 (local, plan != free) đã khai tử — không cấp quyền (LIC-02).
    if (loaded.source === "local" && loaded.plan !== "free") {
      return NO_LICENSE;
    }
    const keyId = loaded.keyId ?? null;
    const machineHash = loaded.machineHash ?? null;
    const token = loaded.token ?? null;
    const lastVerifiedAtMs = loaded.lastVerifiedAtMs ?? null;
    const lastSeenMs = loaded.lastSeenMs ?? null;
    if (keyId !== null && (typeof keyId !== "string" || keyId.length === 0)) {
      return NO_LICENSE;
    }
    if (machineHash !== null && typeof machineHash !== "string") {
      return NO_LICENSE;
    }
    // License đã ký mà mất token thì không verify được → không cấp quyền.
    if (loaded.source === "signed" && (token === null || token.length === 0)) {
      return NO_LICENSE;
    }
    if (
      (lastVerifiedAtMs !== null && !Number.isFinite(lastVerifiedAtMs)) ||
      (lastSeenMs !== null && !Number.isFinite(lastSeenMs))
    ) {
      return NO_LICENSE;
    }
    return {
      plan: loaded.plan,
      expiresAtMs: loaded.expiresAtMs,
      status: loaded.status,
      source: loaded.source,
      keyId,
      machineHash,
      token,
      lastVerifiedAtMs,
      lastSeenMs,
    };
  } catch {
    return NO_LICENSE;
  }
}
