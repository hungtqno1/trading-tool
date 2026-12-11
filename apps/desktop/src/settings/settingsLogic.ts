/**
 * Logic thuần của màn Cài đặt + FirstRun — Giai đoạn 5, nhóm D.
 *
 * File này KHÔNG import React/Tauri, chạy được trong Node để test:
 * định nghĩa field nhập key, validate, tính key còn thiếu, cổng kiểm
 * tra kết nối. Giá trị key thật không bao giờ đi qua đây dưới dạng
 * log hay chuỗi hiển thị đầy đủ — secret chỉ hiển thị qua maskSecret.
 *
 * V11-3b (D-38): OANDA đã bị drop 01/12/2026, engine không dùng — bỏ
 * field + check OANDA khỏi Cài đặt (giữ OandaProvider trong repo).
 */

import {
  maskSecret,
  type CredentialId,
  type CredentialStorageKind,
} from "@goldpulse/providers/src/credentials.js";

export { maskSecret };

/** Một ô nhập trong màn Cài đặt. secret=true: password + masked; false: định danh, hiện đủ. */
export interface CredentialFieldDef {
  id: CredentialId;
  provider: string;
  label: string;
  hint: string;
  secret: boolean;
  placeholder: string;
}

/**
 * Thứ tự hiển thị = thứ tự ưu tiên nguồn live (vàng trước, tin tức/
 * vĩ mô sau, Telegram cuối). Ghi chú lấy từ ADR-0005/0007 + tài liệu
 * thiết kế §6 (không bịa giới hạn gói).
 *
 * V11-3b (spec §3.2–§3.3): Twelve Data là key BẮT BUỘC duy nhất để có
 * vàng live; các key còn lại là TÙY CHỌN và hint ghi rõ vai trò THẬT
 * trong app (vd. AllTick "dự phòng (chưa dùng cho biểu đồ)" — D-42).
 */
export const CREDENTIAL_FIELD_DEFS: readonly CredentialFieldDef[] = [
  {
    id: "twelvedata",
    provider: "Twelve Data",
    label: "API key Twelve Data",
    hint: "Vàng live (XAUUSD/XAGUSD). Gói miễn phí Basic: 800 credit/ngày, không cần thẻ.",
    secret: true,
    placeholder: "Nhập API key Twelve Data…",
  },
  {
    id: "alltick",
    provider: "AllTick",
    label: "API key AllTick",
    hint: "Dự phòng (chưa dùng cho biểu đồ) — hiện chỉ dùng ở “Kiểm tra kết nối”, engine chưa dùng.",
    secret: true,
    placeholder: "Nhập API key AllTick…",
  },
  {
    id: "marketaux",
    provider: "MarketAux",
    label: "API token MarketAux",
    hint: "Tin tức + sentiment (gói Free: 100 request/ngày). App hiện chưa gọi nguồn này.",
    secret: true,
    placeholder: "Nhập API token MarketAux…",
  },
  {
    id: "fred",
    provider: "FRED",
    label: "API key FRED",
    hint: "Dữ liệu vĩ mô (CPI, thất nghiệp, lãi suất, lợi suất 10 năm) — hiện ở thẻ Bối cảnh vĩ mô trong tab Quyết định. Cần ghi attribution khi hiển thị.",
    secret: true,
    placeholder: "Nhập API key FRED…",
  },
  {
    id: "goldapi",
    provider: "goldApi.dev",
    label: "API key goldApi.dev",
    hint: "Giá spot vàng/bạc đối chiếu — hiện chỉ dùng ở “Kiểm tra kết nối” (gói Free: 100 request/giờ).",
    secret: true,
    placeholder: "Nhập API key goldApi.dev…",
  },
  {
    id: "coingecko",
    provider: "CoinGecko Demo",
    label: "API key CoinGecko (Demo)",
    hint: "Giá coin đối chiếu — hiện chỉ dùng ở “Kiểm tra kết nối”. Key Demo là tùy chọn — không có key vẫn chạy keyless, nhưng giới hạn thấp hơn.",
    secret: true,
    placeholder: "Nhập API key CoinGecko Demo…",
  },
  {
    id: "telegram-bot-token",
    provider: "Telegram",
    label: "Bot token Telegram",
    hint: "Tạo bot qua @BotFather. Token có dạng <số>:<chuỗi>.",
    secret: true,
    placeholder: "Nhập bot token…",
  },
  {
    id: "telegram-chat-id",
    provider: "Telegram",
    label: "ChatId Telegram",
    hint: "Nhắn cho bot rồi lấy chatId (vd. qua getUpdates). Chat nhóm bắt đầu bằng -.",
    secret: false,
    placeholder: "VD: 123456789",
  },
];

/** Nhóm field theo nhà cung cấp — nút "Kiểm tra kết nối" chạy theo nhóm. */
export interface CredentialGroup {
  provider: string;
  fieldIds: readonly CredentialId[];
  /**
   * V11-3b (spec §3.5): muc hien thi — "required" = bat buoc (chi Twelve
   * Data), "optional" = tuy chon. registerUrl = trang dang ky key chinh
   * thuc (spec §3.4); mo bang trinh duyet ngoai, app khong cham tai khoan.
   */
  section: "required" | "optional";
  registerUrl?: string;
}

export const CREDENTIAL_GROUPS: readonly CredentialGroup[] = [
  {
    provider: "Twelve Data",
    fieldIds: ["twelvedata"],
    section: "required",
    registerUrl: "https://twelvedata.com/register",
  },
  {
    provider: "AllTick",
    fieldIds: ["alltick"],
    section: "optional",
    registerUrl: "https://alltick.co",
  },
  {
    provider: "MarketAux",
    fieldIds: ["marketaux"],
    section: "optional",
    registerUrl: "https://marketaux.com",
  },
  {
    provider: "FRED",
    fieldIds: ["fred"],
    section: "optional",
    registerUrl: "https://fred.stlouisfed.org",
  },
  {
    provider: "goldApi.dev",
    fieldIds: ["goldapi"],
    section: "optional",
    registerUrl: "https://goldapi.dev/docs/quickstart",
  },
  {
    provider: "CoinGecko Demo",
    fieldIds: ["coingecko"],
    section: "optional",
    registerUrl: "https://www.coingecko.com",
  },
  {
    provider: "Telegram",
    fieldIds: ["telegram-bot-token", "telegram-chat-id"],
    section: "optional",
    registerUrl: "https://t.me/BotFather",
  },
];

export function fieldDef(id: CredentialId): CredentialFieldDef {
  const def = CREDENTIAL_FIELD_DEFS.find((d) => d.id === id);
  if (!def) throw new Error(`Khong co dinh nghia field cho credential: ${id}`);
  return def;
}

/** Nhóm chứa field (để hiển thị + kiểm tra kết nối theo nhóm). */
export function groupOf(id: CredentialId): CredentialGroup {
  const group = CREDENTIAL_GROUPS.find((g) => g.fieldIds.includes(id));
  if (!group) throw new Error(`Khong co nhom cho credential: ${id}`);
  return group;
}

/** Phím Escape có đóng modal không (hotfix CSP/Settings) — handler
 *  keydown trong SettingsModal gọi hàm này; wiring kiểm bằng code-read. */
export function isEscapeKey(key: string): boolean {
  return key === "Escape";
}

/**
 * Xóa kết quả "Kiểm tra kết nối" cũ của nhóm chứa field — gọi khi Lưu/Xóa
 * key của field đó, để kết quả cũ không còn hiển thị sau khi key đã đổi.
 * Trả về bản sao mới, không sửa record gốc.
 */
export function clearCheckResultForField<T>(
  results: Partial<Record<string, T>>,
  fieldId: CredentialId,
): Partial<Record<string, T>> {
  const next = { ...results };
  delete next[groupOf(fieldId).provider];
  return next;
}

// ---- Validate ----

/** Lỗi validate, hoặc null khi hợp lệ. Không kèm giá trị vào thông báo. */
export function validateSecretValue(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === "") return "Chưa nhập key";
  if (/\s/.test(trimmed)) return "Key không chứa khoảng trắng";
  if (trimmed.length > 2048) return "Key quá dài";
  return null;
}

export function validateTelegramBotToken(value: string): string | null {
  const base = validateSecretValue(value);
  if (base !== null) return base;
  if (!/^\d+:[\w-]{10,}$/.test(value.trim())) {
    return "Token bot có dạng <số>:<chuỗi> — lấy từ @BotFather";
  }
  return null;
}

export function validateTelegramChatId(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === "") return "Chưa nhập chatId";
  if (!/^-?\d{5,}$/.test(trimmed)) return "ChatId là dãy số (chat nhóm bắt đầu bằng -)";
  return null;
}

/** Validate theo từng field id. */
export function validateFieldValue(id: CredentialId, value: string): string | null {
  if (id === "telegram-bot-token") return validateTelegramBotToken(value);
  if (id === "telegram-chat-id") return validateTelegramChatId(value);
  return validateSecretValue(value);
}

// ---- Key còn thiếu (FirstRunModal) ----

export interface MissingKeyRow {
  name: string;
  detail: string;
}

/**
 * Các dòng "key còn thiếu" cho màn chào mừng — giữ đúng 3 dòng (V11-3b
 * bo dong OANDA theo D-38; Telegram là kênh cảnh báo, không nằm trong
 * danh sách key dữ liệu live). Một dòng được tính là thiếu khi bất kỳ
 * field bắt buộc nào của dòng đó chưa cấu hình.
 */
export const MISSING_KEY_GROUPS: readonly {
  name: string;
  detail: string;
  ids: readonly CredentialId[];
}[] = [
  {
    name: "Twelve Data",
    detail: "vàng live + huấn luyện AI cho vàng",
    ids: ["twelvedata"],
  },
  { name: "AllTick", detail: "", ids: ["alltick"] },
  {
    name: "MarketAux / FRED / goldApi.dev / CoinGecko Demo",
    detail: "",
    ids: ["marketaux", "fred", "goldapi", "coingecko"],
  },
];

export function computeMissingKeys(
  configured: Readonly<Partial<Record<CredentialId, boolean>>>,
): MissingKeyRow[] {
  const out: MissingKeyRow[] = [];
  for (const group of MISSING_KEY_GROUPS) {
    if (group.ids.some((id) => configured[id] !== true)) {
      out.push({ name: group.name, detail: group.detail });
    }
  }
  return out;
}

/** true khi mọi key dữ liệu live đã cấu hình đủ. */
export function allDataKeysConfigured(
  configured: Readonly<Partial<Record<CredentialId, boolean>>>,
): boolean {
  return computeMissingKeys(configured).length === 0;
}

// ---- Cổng kiểm tra kết nối ----

export type ConnectionGate = { ok: true } | { ok: false; reason: string };

/**
 * Cổng kiểm tra kết nối: chỉ gọi mạng khi đã nhập đủ key của nhóm;
 * chưa nhập thì báo rõ chưa cấu hình và KHÔNG gọi mạng.
 */
export function canCheckConnection(
  provider: string,
  configured: Readonly<Partial<Record<CredentialId, boolean>>>,
): ConnectionGate {
  const group = CREDENTIAL_GROUPS.find((g) => g.provider === provider);
  if (!group) return { ok: false, reason: "Nhóm cấu hình không xác định" };
  const missing = group.fieldIds.filter((id) => configured[id] !== true);
  if (missing.length === 0) return { ok: true };
  const names = missing.map((id) => fieldDef(id).label).join(", ");
  return { ok: false, reason: `Chưa cấu hình: ${names} — nhập key trước, không gọi mạng` };
}

// ---- Ghi chú nơi lưu trữ (banner màn Cài đặt) ----

export function storageNote(kind: CredentialStorageKind, demo: boolean): string {
  if (demo) {
    return (
      "Bản demo trên web — các ô nhập bị vô hiệu hóa, không nhập/lưu key thật ở đây. " +
      "Mở app desktop Windows để nhập key."
    );
  }
  if (kind === "credential-manager") {
    return (
      "Key được lưu trong Windows Credential Manager (mã hóa DPAPI) — " +
      "không lưu dạng rõ trong file hay log. Chỉ hiển thị 4 ký tự cuối."
    );
  }
  return (
    "Đang chỉ lưu key trong bộ nhớ phiên — đóng app là mất key, cần nhập lại. " +
    "Lưu bền qua Windows Credential Manager sẽ hoàn thiện sau (xem ADR-0020)."
  );
}

/** Nhãn nơi lưu sau khi bấm Lưu (báo rõ đã lưu ở đâu — yêu cầu nhiệm vụ). */
export function savedWhereNote(kind: CredentialStorageKind, demo: boolean): string {
  if (demo) return "Bản demo — không lưu key";
  if (kind === "credential-manager") return "Đã lưu trong Windows Credential Manager";
  return "Đã lưu trong bộ nhớ phiên (đóng app là mất)";
}
