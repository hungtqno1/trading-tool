/**
 * CredentialStore — Giai đoạn 5, nhóm D (NFR-08, FR-20, TC-13).
 *
 * Interface chung để lấy / lưu / xóa API key theo từng provider id, dùng
 * chung cho mọi adapter (qua ApiKeyStore) và cho kênh Telegram (qua
 * TelegramCredentialStore). Quy tắc an toàn:
 *
 * - Key KHÔNG BAO GIỜ lưu dạng rõ trong file, localStorage hay log — chỉ
 *   đi trong bộ nhớ từ store tới endpoint HTTPS của nhà cung cấp.
 * - Không hard-code key; test chỉ dùng store mock + giá trị giả.
 * - Store bền thật trên desktop là Windows Credential Manager (DPAPI),
 *   qua Tauri command + crate `keyring` (xem ADR-0020 và
 *   apps/desktop/src/credentials/tauriCredentialStore.ts). Store trong
 *   file này — InMemoryCredentialStore — chỉ giữ trong bộ nhớ phiên.
 */

import type { ApiKeyStore } from "./base.js";

/**
 * Mọi id credential app quản lý. Provider id trùng với `id` của adapter
 * (twelvedata / alltick / oanda / marketaux / fred / goldapi /
 * coingecko); OANDA cần thêm accountID, Telegram cần bot token + chatId.
 */
export type CredentialId =
  | "twelvedata"
  | "alltick"
  | "oanda"
  | "oanda-account"
  | "marketaux"
  | "fred"
  | "goldapi"
  | "coingecko"
  | "telegram-bot-token"
  | "telegram-chat-id";

export const CREDENTIAL_IDS: readonly CredentialId[] = [
  "twelvedata",
  "alltick",
  "oanda",
  "oanda-account",
  "marketaux",
  "fred",
  "goldapi",
  "coingecko",
  "telegram-bot-token",
  "telegram-chat-id",
];

/** Tên service trong Windows Credential Manager (Rust + frontend phải khớp). */
export const CREDENTIAL_SERVICE_NAME = "GoldPulse Desktop";

/** Độ dài tối đa của một giá trị credential (key thật đều ngắn hơn nhiều). */
export const MAX_CREDENTIAL_LENGTH = 2048;

const CREDENTIAL_ID_SET: ReadonlySet<string> = new Set(CREDENTIAL_IDS);

export function isCredentialId(value: string): value is CredentialId {
  return CREDENTIAL_ID_SET.has(value);
}

/**
 * Chuẩn hóa giá trị trước khi lưu: cắt khoảng trắng đầu/cuối (dán nhầm),
 * từ chối rỗng hoặc quá dài. Throw Error chung chung — KHÔNG kèm giá trị.
 */
export function normalizeCredentialValue(value: string): string {
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.length > MAX_CREDENTIAL_LENGTH) {
    throw new Error("Gia tri credential rong hoac qua dai");
  }
  return trimmed;
}

export type CredentialStorageKind = "credential-manager" | "session";

/**
 * Store credential tối thiểu. Mọi implementation đều async để backend
 * Tauri (invoke) và backend bộ nhớ dùng chung một interface.
 */
export interface CredentialStore {
  get(id: CredentialId): Promise<string | null>;
  set(id: CredentialId, value: string): Promise<void>;
  delete(id: CredentialId): Promise<void>;
  has(id: CredentialId): Promise<boolean>;
}

/**
 * Store chỉ giữ trong bộ nhớ phiên: đóng app là mất key, không ghi ra
 * file/localStorage/log. Dùng cho bản web artifact demo và làm fallback
 * khi backend Tauri chưa có lệnh credential_* (xem ADR-0020).
 */
export class InMemoryCredentialStore implements CredentialStore {
  readonly kind: CredentialStorageKind = "session";
  private readonly values = new Map<CredentialId, string>();

  async get(id: CredentialId): Promise<string | null> {
    return this.values.get(id) ?? null;
  }

  async set(id: CredentialId, value: string): Promise<void> {
    this.values.set(id, normalizeCredentialValue(value));
  }

  async delete(id: CredentialId): Promise<void> {
    this.values.delete(id);
  }

  async has(id: CredentialId): Promise<boolean> {
    return this.values.has(id);
  }

  /** Xóa toàn bộ key trong phiên. */
  clear(): void {
    this.values.clear();
  }
}

/**
 * Hiển thị key dạng masked: chỉ 4 ký tự cuối, còn lại là dấu •.
 * null / rỗng → "" (UI tự hiển thị "Chưa nhập"). Không bao giờ trả về
 * toàn bộ giá trị.
 */
export function maskSecret(value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  if (value.length <= 4) return "••••";
  return "•".repeat(8) + value.slice(-4);
}

/**
 * Adapter ApiKeyStore (packages/providers/src/base.ts) trên một
 * CredentialStore: provider id lạ (vd. "binance" — không cần key) thì
 * trả null thay vì throw, để adapter tự báo "chưa cấu hình".
 */
export function createApiKeyStore(store: CredentialStore): ApiKeyStore {
  return {
    getKey: (providerId: string): Promise<string | null> => {
      if (!isCredentialId(providerId)) return Promise.resolve(null);
      return store.get(providerId);
    },
  };
}

/**
 * Kiểu credential Telegram — khớp cấu trúc với
 * TelegramCredentialStore trong packages/alerts/src/telegram.ts (định
 * nghĩa lại ở đây để packages/providers không import ngược
 * @goldpulse/alerts; hai interface tương thích cấu trúc nên
 * TelegramChannel nhận trực tiếp adapter này).
 */
export interface TelegramCredentials {
  botToken: string;
  chatId: string;
}

export interface TelegramCredentialStore {
  getCredentials(): Promise<TelegramCredentials | null>;
}

/** Adapter TelegramCredentialStore trên một CredentialStore chung. */
export function createTelegramCredentialStore(store: CredentialStore): TelegramCredentialStore {
  return {
    getCredentials: async (): Promise<TelegramCredentials | null> => {
      const [botToken, chatId] = await Promise.all([
        store.get("telegram-bot-token"),
        store.get("telegram-chat-id"),
      ]);
      if (botToken === null || botToken === "" || chatId === null || chatId === "") {
        return null;
      }
      return { botToken, chatId };
    },
  };
}
