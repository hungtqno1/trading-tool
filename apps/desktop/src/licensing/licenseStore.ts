/**
 * Nối license/phiên với localStorage — LIC-HARD lát 1 (ADR-0058; GD7 ADR-0028).
 *
 * - Chỉ lưu LicenseState (license đã ký + plan/hạn) và vai trò phiên.
 *   Key thô KHÔNG bao giờ được lưu bền (đã nhập là quên). License đã ký
 *   (token) ĐƯỢC lưu — sửa token cũng vô ích vì chữ ký sẽ trượt khi
 *   verify lại (LIC-12).
 * - Khóa lưu trữ v2 ("goldpulse.license.v2"): dữ liệu v1 (GD7, plan+hạn
 *   rời từ key checksum) KHÔNG được đọc nữa — key v1 đã khai tử (LIC-02);
 *   dữ liệu v1 còn sót trong localStorage chỉ là rác vô hại.
 * - localStorage lỗi/đầy/không có thì store bộ nhớ fallback, app vẫn
 *   chạy ở gói Free / phiên user (fail-safe, không crash).
 * - Verify lại license đã lưu: `refreshStoredLicense()` (async — cần mã
 *   máy qua lệnh Rust) chạy khi mở app (main.tsx) + khi mở Cài đặt.
 *   loadLicenseState() giữ đồng bộ như cũ (chỉ đọc, không verify) để
 *   mọi getLicense() hiện có không đổi chữ ký.
 * - File này chạy trong app (browser/Tauri webview) nên được phép dùng
 *   localStorage; logic phân quyền thuần vẫn nằm ở @goldpulse/licensing.
 */

import {
  EMBEDDED_PUBLIC_KEYS,
  NO_LICENSE,
  USER_SESSION,
  activateSignedLicense,
  createMemoryLicenseStore,
  createMemorySessionStore,
  normalizeLicense,
  readLicense,
  readSession,
  type EmbeddedPublicKeys,
  type LicenseState,
  type LicenseStore,
  type Session,
  type SessionStore,
} from "@goldpulse/licensing";
import { getMachineFingerprint } from "./machineFingerprint.js";

/** Key localStorage lưu license đã ký — token + plan/hạn, KHÔNG lưu key thô. */
export const LICENSE_STORAGE_KEY = "goldpulse.license.v2";
/** Key localStorage lưu vai trò phiên Admin/User. */
export const SESSION_STORAGE_KEY = "goldpulse.session.v1";

function storageAvailable(): boolean {
  try {
    return typeof localStorage !== "undefined";
  } catch {
    return false;
  }
}

function readJson(key: string): unknown {
  try {
    if (!storageAvailable()) return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): boolean {
  try {
    if (!storageAvailable()) return false;
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function removeKey(key: string): void {
  try {
    if (!storageAvailable()) return;
    localStorage.removeItem(key);
  } catch {
    /* bỏ qua — không xóa được thì dữ liệu cũ vẫn bị readLicense lọc */
  }
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNullableMs(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** LicenseStore lưu localStorage (fallback bộ nhớ khi không ghi được). */
export function createLocalLicenseStore(): LicenseStore {
  const memory = createMemoryLicenseStore();
  return {
    load(): LicenseState | null {
      const parsed = readJson(LICENSE_STORAGE_KEY);
      if (parsed === null) return memory.load();
      if (typeof parsed !== "object" || parsed === null) return null;
      const candidate = parsed as Partial<LicenseState>;
      if (
        candidate.plan !== "free" &&
        candidate.plan !== "pro-execution" &&
        candidate.plan !== "pro-full" &&
        candidate.plan !== "vip"
      ) {
        return null;
      }
      if (
        candidate.status !== "active" &&
        candidate.status !== "expired" &&
        candidate.status !== "none" &&
        candidate.status !== "suspended"
      ) {
        return null;
      }
      if (candidate.source !== "local" && candidate.source !== "signed") {
        return null;
      }
      return {
        plan: candidate.plan,
        expiresAtMs: asNullableMs(candidate.expiresAtMs),
        status: candidate.status ?? "active",
        source: candidate.source ?? "local",
        keyId: asNullableString(candidate.keyId),
        machineHash: asNullableString(candidate.machineHash),
        token: asNullableString(candidate.token),
        lastVerifiedAtMs: asNullableMs(candidate.lastVerifiedAtMs),
        lastSeenMs: asNullableMs(candidate.lastSeenMs),
      };
    },
    save(license: LicenseState): void {
      memory.save(license);
      writeJson(LICENSE_STORAGE_KEY, license);
    },
    clear(): void {
      memory.clear();
      removeKey(LICENSE_STORAGE_KEY);
    },
  };
}

/** SessionStore lưu localStorage (fallback bộ nhớ khi không ghi được). */
export function createLocalSessionStore(): SessionStore {
  const memory = createMemorySessionStore();
  return {
    load(): Session | null {
      const parsed = readJson(SESSION_STORAGE_KEY);
      if (parsed === null) return memory.load();
      if (typeof parsed !== "object" || parsed === null) return null;
      const candidate = parsed as Partial<Session>;
      if (candidate.role !== "admin" && candidate.role !== "user") return null;
      return { role: candidate.role };
    },
    save(session: Session): void {
      memory.save(session);
      writeJson(SESSION_STORAGE_KEY, session);
    },
    clear(): void {
      memory.clear();
      removeKey(SESSION_STORAGE_KEY);
    },
  };
}

/** Đọc license hiện tại của máy (thiếu/hỏng → Free). */
export function loadLicenseState(): LicenseState {
  return readLicense(createLocalLicenseStore());
}

/** Đọc phiên hiện tại của máy (thiếu/hỏng → user thường). */
export function loadSessionState(): Session {
  return readSession(createLocalSessionStore());
}

/** Lưu license (license đã ký + plan/hạn — không lưu key thô). */
export function saveLicenseState(license: LicenseState): void {
  createLocalLicenseStore().save(license);
}

/** Lưu vai trò phiên. */
export function saveSessionState(session: Session): void {
  createLocalSessionStore().save(session);
}

/** Xóa license về Free (dùng khi key hết hạn bị thu hồi / đổi gói). */
export function clearLicenseState(): void {
  createLocalLicenseStore().clear();
}

/**
 * Verify lại license đã ký đang lưu + neo mốc chống chỉnh đồng hồ (LIC-12, LIC-06).
 *
 * - Không có license đã ký → trả state hiện tại (không làm gì).
 * - Không đọc được mã máy trong runtime này (bản web) → vẫn verify
 *   chữ ký, chỉ bỏ qua so sánh mid (QC-6): token bị sửa vẫn bị phát
 *   hiện và xóa; token hợp lệ thì giữ nguyên state.
 * - Token verify trượt (sửa token / sai máy / hết hạn / key placeholder)
 *   → XÓA license, về Free.
 * - Token verify được → chuẩn hóa (đẩy mốc lastSeenMs lên đơn điệu) và
 *   lưu lại nếu có thay đổi.
 * - Không throw: lỗi nào cũng trả về state hiện tại (fail-safe).
 *
 * @param getMachineHash — inject để test (bản thật dùng lệnh Rust).
 * @param nowMs — thời điểm kiểm tra (mặc định Date.now()).
 * @param publicKeys — map kid → public key (mặc định key nhúng trong
 *   app; test truyền map khóa tạm).
 */
export async function refreshStoredLicense(
  getMachineHash: () => Promise<string | null> = () => getMachineFingerprint(),
  nowMs: number = Date.now(),
  publicKeys: EmbeddedPublicKeys = EMBEDDED_PUBLIC_KEYS,
): Promise<LicenseState> {
  try {
    const store = createLocalLicenseStore();
    const stored = readLicense(store);
    if (stored.source !== "signed" || stored.token === null) return stored;
    const machineHash = await getMachineHash().catch(() => null);
    // QC-6: không đọc được mã máy vẫn verify chữ ký (không cần mã máy),
    // chỉ bỏ qua so sánh mid — token bị sửa vẫn bị phát hiện.
    const activated = await activateSignedLicense(
      stored.token,
      machineHash,
      nowMs,
      publicKeys,
      machineHash === null ? { skipMachineCheck: true } : {},
    );
    if (!activated.ok) {
      store.clear();
      return NO_LICENSE;
    }
    const next: LicenseState = {
      ...activated.license,
      lastVerifiedAtMs: stored.lastVerifiedAtMs,
      lastSeenMs: Math.max(stored.lastSeenMs ?? nowMs, nowMs),
    };
    const normalized = normalizeLicense(next, nowMs);
    if (JSON.stringify(normalized) !== JSON.stringify(stored)) {
      store.save(normalized);
    }
    return normalized;
  } catch {
    return loadLicenseState();
  }
}

export { NO_LICENSE, USER_SESSION };
export type { LicenseState, Session };
