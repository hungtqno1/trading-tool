/**
 * Nối license/phiên với localStorage — GD7 (ADR-0028).
 *
 * - Chỉ lưu LicenseState (plan + hạn) và vai trò phiên. Key thô KHÔNG
 *   bao giờ được lưu bền (đã nhập là quên — kích hoạt xong chỉ giữ
 *   plan/hạn). Không lưu key/token/secret nào khác ở đây.
 * - localStorage lỗi/đầy/không có thì store bộ nhớ fallback, app vẫn
 *   chạy ở gói Free / phiên user (fail-safe, không crash).
 * - File này chạy trong app (browser/Tauri webview) nên được phép dùng
 *   localStorage; logic phân quyền thuần vẫn nằm ở @goldpulse/licensing.
 */

import {
  NO_LICENSE,
  USER_SESSION,
  createMemoryLicenseStore,
  createMemorySessionStore,
  readLicense,
  readSession,
  type LicenseState,
  type LicenseStore,
  type Session,
  type SessionStore,
} from "@goldpulse/licensing";

/** Key localStorage lưu license — CHỈ plan + hạn, KHÔNG lưu key thô. */
export const LICENSE_STORAGE_KEY = "goldpulse.license.v1";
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

/** LicenseStore lưu localStorage (fallback bộ nhớ khi không ghi được). */
export function createLocalLicenseStore(): LicenseStore {
  const memory = createMemoryLicenseStore();
  return {
    load(): LicenseState | null {
      const parsed = readJson(LICENSE_STORAGE_KEY);
      if (parsed === null) return memory.load();
      if (typeof parsed !== "object" || parsed === null) return null;
      const candidate = parsed as Partial<LicenseState>;
      if (candidate.plan !== "free" && candidate.plan !== "pro" && candidate.plan !== "vip") {
        return null;
      }
      return {
        plan: candidate.plan,
        expiresAtMs: candidate.expiresAtMs ?? null,
        status: candidate.status ?? "active",
        source: "local",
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

/** Lưu license (chỉ plan + hạn — không lưu key thô). */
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

export { NO_LICENSE, USER_SESSION };
export type { LicenseState, Session };
