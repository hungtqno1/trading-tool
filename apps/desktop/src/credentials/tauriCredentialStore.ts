/**
 * CredentialStore cho desktop — Giai đoạn 5, nhóm D (NFR-08, FR-20).
 *
 * Backend chính: Windows Credential Manager (DPAPI) qua Tauri command
 * `credential_*` trong apps/desktop/src-tauri/src/main.rs (crate
 * `keyring` 3.x, service "GoldPulse Desktop"). Frontend KHÔNG tự lưu
 * key ra file/localStorage — mọi thao tác bền đều đi qua invoke.
 *
 * Phân tầng (đánh giá ở ADR-0020):
 * - Chạy trong Tauri + lệnh credential_* có mặt → kind
 *   "credential-manager" (lưu bền, mã hóa DPAPI).
 * - Chạy trong Tauri nhưng lệnh thiếu (bản build cũ) → fallback bộ nhớ
 *   phiên, UI phải báo rõ "chỉ lưu trong phiên".
 * - Bản web artifact demo (không có __TAURI_INTERNALS__) → chế độ demo:
 *   store bộ nhớ phiên nhưng UI VÔ HIỆU HÓA ô nhập, không cho nhập/lưu
 *   key thật (xem SettingsModal).
 *
 * LazyCredentialStore là singleton engine/UI dùng chung: constructor
 * đồng bộ (không invoke lúc tạo), backend được xác minh lười biếng ở
 * lần dùng đầu tiên. Lỗi invoke ở lần xác minh → fallback bộ nhớ phiên.
 */

import {
  InMemoryCredentialStore,
  normalizeCredentialValue,
  type CredentialId,
  type CredentialStorageKind,
  type CredentialStore,
} from "@goldpulse/providers/src/credentials.js";

export type TauriInvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

/** Invoke mặc định: import lười @tauri-apps/api/core (web artifact vẫn build được). */
export async function defaultInvoke(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(cmd, args);
}

/** true khi đang chạy trong webview Tauri thật (mẫu đã dùng ở engine.ts). */
export function isTauriRuntime(): boolean {
  try {
    return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  } catch {
    return false;
  }
}

/**
 * Store Tauri thuần: gọi thẳng lệnh credential_* (không fallback).
 * set() validate ở frontend trước khi invoke (cắt khoảng trắng, từ
 * chối rỗng — giống InMemoryCredentialStore; Rust cũng kiểm tra lại).
 */
export class TauriCredentialStore implements CredentialStore {
  readonly kind: CredentialStorageKind = "credential-manager";
  private readonly invokeFn: TauriInvokeFn;

  constructor(invokeFn: TauriInvokeFn = defaultInvoke) {
    this.invokeFn = invokeFn;
  }

  async get(id: CredentialId): Promise<string | null> {
    const value = await this.invokeFn("credential_get", { id });
    return typeof value === "string" ? value : null;
  }

  async set(id: CredentialId, value: string): Promise<void> {
    await this.invokeFn("credential_set", { id, value: normalizeCredentialValue(value) });
  }

  async delete(id: CredentialId): Promise<void> {
    await this.invokeFn("credential_delete", { id });
  }

  async has(id: CredentialId): Promise<boolean> {
    const value = await this.invokeFn("credential_has", { id });
    return value === true;
  }
}

export interface CredentialStorageStatus {
  /** Nơi key đang thực sự được lưu (đã xác minh, không phải đoán). */
  kind: CredentialStorageKind;
  /** true = bản web demo: UI phải vô hiệu hóa ô nhập key thật. */
  demo: boolean;
  /** true khi lệnh credential_* của Rust đã trả lời. */
  backendVerified: boolean;
}

export interface LazyCredentialStoreOptions {
  invokeFn?: TauriInvokeFn;
  /** Tiêm cho test; mặc định đọc __TAURI_INTERNALS__ thật. */
  isTauri?: boolean;
}

/**
 * Store dùng chung cho engine + UI: backend được chọn 1 lần duy nhất
 * (promise cache), lười biếng ở lần dùng đầu. Nếu backend Tauri lỗi
 * (lệnh chưa có, Credential Manager không khả dụng) thì dùng bộ nhớ
 * phiên cho mọi lần gọi sau — không throw ra UI/engine.
 */
export class LazyCredentialStore implements CredentialStore {
  /** Backend kỳ vọng (đồng bộ): Tauri → credential-manager, web → session. */
  readonly kind: CredentialStorageKind;
  /** true = bản web demo (không chạy trong Tauri). */
  readonly isDemo: boolean;
  private readonly invokeFn: TauriInvokeFn;
  private readonly isTauri: boolean;
  private backendPromise: Promise<CredentialStore> | null = null;
  private verified = false;

  constructor(opts: LazyCredentialStoreOptions = {}) {
    this.invokeFn = opts.invokeFn ?? defaultInvoke;
    this.isTauri = opts.isTauri ?? isTauriRuntime();
    this.isDemo = !this.isTauri;
    this.kind = this.isTauri ? "credential-manager" : "session";
  }

  private resolveBackend(): Promise<CredentialStore> {
    if (this.backendPromise) return this.backendPromise;
    this.backendPromise = (async (): Promise<CredentialStore> => {
      if (!this.isTauri) return new InMemoryCredentialStore();
      try {
        const backend = await this.invokeFn("credential_backend", {});
        if (backend !== "credential-manager") throw new Error("backend khong dung");
        const tauri = new TauriCredentialStore(this.invokeFn);
        // Xác minh lệnh đọc có thật (bản build cũ có thể thiếu lệnh).
        await tauri.has("twelvedata");
        this.verified = true;
        return tauri;
      } catch {
        this.verified = false;
        return new InMemoryCredentialStore();
      }
    })();
    return this.backendPromise;
  }

  /** Trạng thái lưu trữ đã xác minh (SettingsModal hiển thị banner theo đây). */
  async getStatus(): Promise<CredentialStorageStatus> {
    const backend = await this.resolveBackend();
    const kind: CredentialStorageKind =
      backend instanceof TauriCredentialStore ? "credential-manager" : "session";
    return { kind, demo: this.isDemo, backendVerified: this.verified };
  }

  async get(id: CredentialId): Promise<string | null> {
    return (await this.resolveBackend()).get(id);
  }

  async set(id: CredentialId, value: string): Promise<void> {
    await (await this.resolveBackend()).set(id, value);
  }

  async delete(id: CredentialId): Promise<void> {
    await (await this.resolveBackend()).delete(id);
  }

  async has(id: CredentialId): Promise<boolean> {
    return (await this.resolveBackend()).has(id);
  }
}

let singleton: LazyCredentialStore | null = null;

/** Singleton dùng chung cho engine (Telegram/Twelve Data) + UI Cài đặt. */
export function getCredentialStore(): CredentialStore {
  if (!singleton) singleton = new LazyCredentialStore();
  return singleton;
}

/** Trạng thái lưu trữ đã xác minh của singleton (cho banner màn Cài đặt). */
export async function getCredentialStorageStatus(): Promise<CredentialStorageStatus> {
  if (!singleton) singleton = new LazyCredentialStore();
  return singleton.getStatus();
}
