/**
 * Store license/phiên — GD7 (ADR-0028).
 *
 * Logic pure KHÔNG tự đọc localStorage/file: nơi lưu được inject qua
 * interface LicenseStore/SessionStore. App desktop nối localStorage
 * (apps/desktop/src/licensing/licenseStore.ts); test dùng store bộ nhớ
 * ở đây. Key thô KHÔNG bao giờ qua store này — chỉ lưu LicenseState
 * (plan + hạn) và vai trò phiên.
 */

import {
  ADMIN_SESSION,
  NO_LICENSE,
  USER_SESSION,
  type LicenseState,
  type Session,
} from "./entitlement.js";

/** Nơi lưu license (app tự cài đặt: localStorage/file/SQLite...). */
export interface LicenseStore {
  load(): LicenseState | null;
  save(license: LicenseState): void;
  clear(): void;
}

/** Nơi lưu vai trò phiên Admin/User. */
export interface SessionStore {
  load(): Session | null;
  save(session: Session): void;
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

/** Store phiên trong bộ nhớ — dùng cho test + fallback khi không ghi được. */
export function createMemorySessionStore(initial: Session | null = null): SessionStore {
  let current: Session | null = initial;
  return {
    load(): Session | null {
      return current;
    },
    save(session: Session): void {
      current = { ...session };
    },
    clear(): void {
      current = null;
    },
  };
}

/**
 * Đọc license đã lưu; dữ liệu hỏng/thiếu thì về NO_LICENSE (Free).
 * Dữ liệu hỏng được coi là "không có license" chứ không crash app.
 */
export function readLicense(store: LicenseStore): LicenseState {
  try {
    const loaded = store.load();
    if (loaded === null) return NO_LICENSE;
    if (loaded.plan !== "free" && loaded.plan !== "pro" && loaded.plan !== "vip") {
      return NO_LICENSE;
    }
    if (loaded.status !== "active" && loaded.status !== "expired" && loaded.status !== "none") {
      return NO_LICENSE;
    }
    if (loaded.expiresAtMs !== null && !Number.isFinite(loaded.expiresAtMs)) {
      return NO_LICENSE;
    }
    return loaded;
  } catch {
    return NO_LICENSE;
  }
}

/** Đọc phiên đã lưu; thiếu/hỏng thì về phiên người dùng thường. */
export function readSession(store: SessionStore): Session {
  try {
    const loaded = store.load();
    if (loaded === null) return USER_SESSION;
    if (loaded.role !== "admin" && loaded.role !== "user") return USER_SESSION;
    return loaded;
  } catch {
    return USER_SESSION;
  }
}

/** Bật/tắt tài khoản Admin (profile local của chủ máy). */
export function setAdminRole(store: SessionStore, admin: boolean): Session {
  const session: Session = admin ? ADMIN_SESSION : USER_SESSION;
  store.save(session);
  return session;
}
