/**
 * Kênh Telegram — Giai đoạn 4 (doc §5, FR-15, TC-09).
 *
 * Gửi cảnh báo qua Telegram Bot API. Chạy được trong Node (dùng fetch).
 *
 * Bảo mật (NFR-08): bot token + chat id KHÔNG hard-code, KHÔNG ghi vào
 * file hay log — chỉ lấy từ TelegramCredentialStore (GĐ5: người dùng
 * nhập ở màn Cài đặt, lưu trong Windows Credential Manager) và chỉ đi
 * trong bộ nhớ tới api.telegram.org.
 */

export interface TelegramCredentials {
  botToken: string;
  chatId: string;
}

export interface TelegramCredentialStore {
  getCredentials(): Promise<TelegramCredentials | null>;
}

export interface TelegramSendResult {
  ok: boolean;
  /** true = lỗi tạm thời (mạng / HTTP 5xx), gọi lại sau có thể thành công. */
  retryable: boolean;
}

export interface TelegramChannelOptions {
  store: TelegramCredentialStore;
  fetchImpl?: typeof fetch;
  /** Số lần thử lại sau lần gửi đầu (mặc định 3 → tối đa 4 lần gọi API). */
  maxRetries?: number;
  /** Độ trễ cơ sở (ms) cho backoff hàm mũ: lần thử lại thứ n đợi baseDelayMs * 2^(n-1). */
  baseDelayMs?: number;
}

interface TelegramApiResponse {
  ok: boolean;
  error_code?: number;
  description?: string;
}

const TELEGRAM_API_BASE = "https://api.telegram.org";
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_BASE_DELAY_MS = 200;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Đọc error_code từ body Telegram (nếu parse được) để quyết retryable. */
function parseApiResponse(value: unknown): TelegramApiResponse | null {
  if (!isRecord(value)) return null;
  if (typeof value["ok"] !== "boolean") return null;
  const errorCode = value["error_code"];
  return {
    ok: value["ok"],
    error_code: typeof errorCode === "number" ? errorCode : undefined,
    description: typeof value["description"] === "string" ? value["description"] : undefined,
  };
}

export class TelegramChannel {
  private readonly store: TelegramCredentialStore;
  private readonly fetchImpl: typeof fetch;
  private readonly maxRetries: number;
  private readonly baseDelayMs: number;

  constructor(opts: TelegramChannelOptions) {
    this.store = opts.store;
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch;
    this.maxRetries = opts.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.baseDelayMs = opts.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  }

  /** true khi store có đủ botToken + chatId (không kiểm tra token thật — chỉ API mới biết). */
  async isConfigured(): Promise<boolean> {
    const creds = await this.store.getCredentials();
    return creds !== null && creds.botToken !== "" && creds.chatId !== "";
  }

  /**
   * Gửi một tin nhắn text tới chat đã cấu hình.
   * - Chưa cấu hình (store trả null / thiếu token/chatId): trả
   *   { ok: false, retryable: false } và KHÔNG gọi mạng — kênh ở trạng
   *   thái tắt, không bao giờ làm giả đã gửi.
   * - Lỗi mạng hoặc HTTP 5xx: retry với backoff hàm mũ, tối đa maxRetries
   *   lần; hết lượt vẫn lỗi → { ok: false, retryable: true }.
   * - HTTP 4xx (vd. 401 token sai): KHÔNG retry → { ok: false, retryable: false }.
   */
  async send(text: string): Promise<TelegramSendResult> {
    const creds = await this.store.getCredentials();
    if (creds === null || creds.botToken === "" || creds.chatId === "") {
      return { ok: false, retryable: false };
    }

    const url = `${TELEGRAM_API_BASE}/bot${encodeURIComponent(creds.botToken)}/sendMessage`;
    const body = JSON.stringify({ chat_id: creds.chatId, text });

    let attempt = 0;
    for (;;) {
      attempt += 1;
      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
        });
      } catch {
        // Lỗi mạng: retryable.
        if (attempt <= this.maxRetries) {
          await sleep(this.baseDelayMs * 2 ** (attempt - 1));
          continue;
        }
        return { ok: false, retryable: true };
      }

      if (res.ok) {
        const parsed = await res
          .json()
          .then(parseApiResponse)
          .catch(() => null);
        if (parsed !== null && !parsed.ok) {
          // HTTP 200 nhưng Telegram báo lỗi trong body.
          const retryable = parsed.error_code !== undefined && parsed.error_code >= 500;
          return { ok: false, retryable };
        }
        return { ok: true, retryable: false };
      }

      // HTTP lỗi: 5xx thì retry, 4xx thì không.
      if (res.status >= 500) {
        if (attempt <= this.maxRetries) {
          await sleep(this.baseDelayMs * 2 ** (attempt - 1));
          continue;
        }
        return { ok: false, retryable: true };
      }
      return { ok: false, retryable: false };
    }
  }
}
