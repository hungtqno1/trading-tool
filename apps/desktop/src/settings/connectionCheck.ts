/**
 * Kiểm tra kết nối từng nhà cung cấp — Giai đoạn 5, nhóm D.
 *
 * Nguyên tắc:
 * - CHỈ gọi mạng khi đã nhập đủ key của nhóm (cổng canCheckConnection);
 *   chưa nhập thì trả lý do rõ ràng và KHÔNG gọi fetch lần nào.
 * - Dùng lại provider có sẵn (deep import — KHÔNG dùng barrel
 *   @goldpulse/providers vì replay.ts import node:fs, làm hỏng build
 *   browser, xem ADR-0010) với fetchImpl tiêm được để test bằng mock.
 * - MarketAux/FRED: client của chúng nằm trong packages/market-context
 *   và import barrel providers nên không import được ở desktop — check
 *   gọi thẳng endpoint nhẹ, mirror đúng tham số của client gốc
 *   (marketaux.ts / fred.ts), và ghi rõ ở ADR-0020.
 * - Thông báo lỗi chỉ theo mã HTTP / lỗi chung chung — KHÔNG bao giờ
 *   kèm URL (URL có thể chứa key) hay giá trị key.
 * - Mỗi lần bấm kiểm tra Twelve Data tốn 1 credit (1 lần gọi API);
 *   chỉ chạy khi người dùng bấm nút, có timeout 10 giây.
 * - HOTFIX #2 (CORS, ADR-0031): khi chạy trong Tauri thật, fetch đi
 *   qua lệnh Rust `http_fetch` (reqwest, không chịu CORS) vì AllTick
 *   và FRED không trả Access-Control-Allow-Origin nên WebView2 chặn
 *   fetch trình duyệt tới 2 host này; bản web demo vẫn dùng fetch
 *   trình duyệt. fetchImpl tiêm tường minh (test) luôn được ưu tiên.
 */

import { HttpError, fetchJson } from "@goldpulse/providers/src/base.js";
import {
  createApiKeyStore,
  type CredentialId,
  type CredentialStore,
} from "@goldpulse/providers/src/credentials.js";
import { TwelveDataProvider } from "@goldpulse/providers/src/twelvedata.js";
import { AllTickProvider } from "@goldpulse/providers/src/alltick.js";
import { OandaProvider } from "@goldpulse/providers/src/oanda.js";
import { GoldApiProvider } from "@goldpulse/providers/src/goldapi.js";
import { CoinGeckoProvider } from "@goldpulse/providers/src/coingecko.js";
import {
  defaultInvoke,
  isTauriRuntime,
  type TauriInvokeFn,
} from "../credentials/tauriCredentialStore.js";
import { createTauriFetch } from "./tauriHttp.js";
import { CREDENTIAL_GROUPS, canCheckConnection } from "./settingsLogic.js";

export type ConnectionCheckResult = { ok: true; detail: string } | { ok: false; reason: string };

export interface ConnectionCheckOptions {
  fetchImpl?: typeof fetch;
  nowMs?: number;
  /** Timeout cho 1 lần kiểm tra (mặc định 10.000 ms). */
  timeoutMs?: number;
  /** Invoke Tauri (tiêm cho test); mặc định defaultInvoke. */
  invokeFn?: TauriInvokeFn;
  /** Tiêm cho test; mặc định đọc __TAURI_INTERNALS__ thật. */
  isTauri?: boolean;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const TELEGRAM_API_BASE = "https://api.telegram.org";
const MARKETAUX_BASE_URL = "https://api.marketaux.com/v1";
const FRED_BASE_URL = "https://api.stlouisfed.org/fred";
/** Series FRED dùng để check (lãi suất trái phiếu 10 năm — xem FRED_SERIES). */
const FRED_CHECK_SERIES_ID = "DGS10";

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("het thoi gian cho phan hoi")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

/** Đổi lỗi kỹ thuật thành câu báo cho người dùng — không kèm URL/key. */
function describeError(err: unknown): string {
  if (err instanceof HttpError) {
    if (err.status === 401 || err.status === 403) {
      return "Key/token sai hoặc hết hạn (HTTP 401/403) — kiểm tra lại key đã nhập";
    }
    if (err.status === 429) {
      return "Bị giới hạn tần suất (HTTP 429) — thử lại sau ít phút";
    }
    // HOTFIX #3: 604 KHONG phai HTTP 5xx — day la ma `ret` rieng cua AllTick
    // (code unauthorized: ma giao dich chua duoc phep tren tai khoan), khong
    // phai loi may chu. Phai xu ly TRUOC nhanh >= 500 (604 > 500) neu khong
    // se bao sai thanh "May chu nha cung cap loi" nhu truoc.
    if (err.status === 604) {
      return "Mã giao dịch chưa được phép trên AllTick (604 — code unauthorized) — kiểm tra mã symbol hoặc quyền tài khoản";
    }
    if (err.status === 400 || err.status === 404) {
      return `Yêu cầu không hợp lệ (HTTP ${err.status}) — kiểm tra lại tham số (mã series/symbol)`;
    }
    if (err.status >= 500) {
      return `Máy chủ nhà cung cấp lỗi (HTTP ${err.status}) — thử lại sau`;
    }
    return `Nhà cung cấp từ chối yêu cầu (HTTP ${err.status})`;
  }
  if (err instanceof Error && err.message === "het thoi gian cho phan hoi") {
    return "Hết thời gian chờ (10 giây) — kiểm tra mạng rồi thử lại";
  }
  return "Không kết nối được — kiểm tra mạng rồi thử lại";
}

async function checkTwelveData(
  apiKeys: ReturnType<typeof createApiKeyStore>,
  fetchImpl: typeof fetch,
  nowMs: number,
): Promise<ConnectionCheckResult> {
  const provider = new TwelveDataProvider({ apiKeyStore: apiKeys, fetchImpl });
  const candles = await provider.history("XAUUSD", "1m", nowMs - 120_000, nowMs);
  if (candles.length === 0) {
    return { ok: false, reason: "Máy chủ trả về rỗng — thử lại sau" };
  }
  return { ok: true, detail: `Kết nối OK — lấy được ${candles.length} nến XAUUSD M1` };
}

async function checkAllTick(
  apiKeys: ReturnType<typeof createApiKeyStore>,
  fetchImpl: typeof fetch,
): Promise<ConnectionCheckResult> {
  const provider = new AllTickProvider({ apiKeyStore: apiKeys, fetchImpl });
  await provider.serverTime();
  return { ok: true, detail: "Kết nối OK — AllTick trả về báo giá mới nhất" };
}

async function checkOanda(
  apiKeys: ReturnType<typeof createApiKeyStore>,
  fetchImpl: typeof fetch,
): Promise<ConnectionCheckResult> {
  const provider = new OandaProvider({ apiKeyStore: apiKeys, fetchImpl });
  await provider.serverTime();
  return { ok: true, detail: "Kết nối OK — OANDA trả về nến M1 XAU_USD" };
}

async function checkGoldApi(
  apiKeys: ReturnType<typeof createApiKeyStore>,
  fetchImpl: typeof fetch,
): Promise<ConnectionCheckResult> {
  const provider = new GoldApiProvider({ apiKeyStore: apiKeys, fetchImpl });
  await provider.serverTime();
  return { ok: true, detail: "Kết nối OK — goldApi.dev trả về giá spot XAU/USD" };
}

async function checkCoinGecko(
  apiKeys: ReturnType<typeof createApiKeyStore>,
  fetchImpl: typeof fetch,
): Promise<ConnectionCheckResult> {
  const provider = new CoinGeckoProvider({ apiKeyStore: apiKeys, fetchImpl });
  await provider.connect();
  return { ok: true, detail: "Kết nối OK — CoinGecko trả lời /ping" };
}

async function checkMarketAux(
  store: CredentialStore,
  fetchImpl: typeof fetch,
): Promise<ConnectionCheckResult> {
  const token = await store.get("marketaux");
  if (token === null) return { ok: false, reason: "Chưa cấu hình: API token MarketAux" };
  const params = new URLSearchParams();
  params.set("symbols", "GOLD");
  params.set("filter_entities", "true");
  params.set("language", "en");
  params.set("limit", "1");
  params.set("api_token", token);
  await fetchJson(fetchImpl, `${MARKETAUX_BASE_URL}/news/all?${params.toString()}`, undefined, {
    retries: 0,
  });
  return { ok: true, detail: "Kết nối OK — MarketAux trả về tin tức" };
}

async function checkFred(
  store: CredentialStore,
  fetchImpl: typeof fetch,
): Promise<ConnectionCheckResult> {
  const key = await store.get("fred");
  if (key === null) return { ok: false, reason: "Chưa cấu hình: API key FRED" };
  const params = new URLSearchParams();
  params.set("series_id", FRED_CHECK_SERIES_ID);
  params.set("file_type", "json");
  // HOTFIX #3 addendum (FRED, 01/12/2026): chi xin 1 quan sat moi nhat.
  // Xin toan bo lich su DGS10 (ngay tu 1962, ~15.700 quan sat, ~1,8 MB)
  // vuot gioi han body 1 MB cua lenh Rust http_fetch (main.rs) -> lenh
  // tra loi "http response too large" -> bao chung chung "Khong ket noi
  // duoc". limit=1 + sort_order=desc chi can chung minh key chay.
  params.set("limit", "1");
  params.set("sort_order", "desc");
  params.set("api_key", key);
  await fetchJson(
    fetchImpl,
    `${FRED_BASE_URL}/series/observations?${params.toString()}`,
    undefined,
    {
      retries: 0,
    },
  );
  return { ok: true, detail: "Kết nối OK — FRED trả về quan sát của series DGS10" };
}

async function checkTelegram(
  store: CredentialStore,
  fetchImpl: typeof fetch,
): Promise<ConnectionCheckResult> {
  const [botToken] = await Promise.all([
    store.get("telegram-bot-token"),
    store.get("telegram-chat-id"),
  ]);
  if (botToken === null) return { ok: false, reason: "Chưa cấu hình: Bot token Telegram" };
  const data = await fetchJson(
    fetchImpl,
    `${TELEGRAM_API_BASE}/bot${encodeURIComponent(botToken)}/getMe`,
    undefined,
    { retries: 0 },
  );
  const obj = data as { ok?: unknown; result?: { username?: unknown } } | null;
  if (obj === null || typeof obj !== "object" || obj.ok !== true) {
    return { ok: false, reason: "Telegram từ chối token — kiểm tra lại bot token" };
  }
  const username =
    obj.result !== undefined && typeof obj.result === "object" && obj.result !== null
      ? String((obj.result as { username?: unknown }).username ?? "")
      : "";
  return {
    ok: true,
    detail: username !== "" ? `Kết nối OK — bot @${username} trả lời` : "Kết nối OK — bot trả lời",
  };
}

/**
 * Kiểm tra kết nối theo tên nhà cung cấp (khớp CREDENTIAL_GROUPS).
 * Chưa đủ key → { ok: false } và KHÔNG gọi mạng (xem test).
 */
export async function testProviderConnection(
  provider: string,
  store: CredentialStore,
  opts: ConnectionCheckOptions = {},
): Promise<ConnectionCheckResult> {
  const group = CREDENTIAL_GROUPS.find((g) => g.provider === provider);
  if (!group) return { ok: false, reason: "Nhóm cấu hình không xác định" };

  const configured: Partial<Record<CredentialId, boolean>> = {};
  for (const id of group.fieldIds) configured[id] = await store.has(id);
  const gate = canCheckConnection(provider, configured);
  if (!gate.ok) return { ok: false, reason: gate.reason };

  const fetchImpl =
    opts.fetchImpl ??
    ((opts.isTauri ?? isTauriRuntime())
      ? createTauriFetch(opts.invokeFn ?? defaultInvoke)
      : globalThis.fetch);
  const nowMs = opts.nowMs ?? Date.now();
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const apiKeys = createApiKeyStore(store);

  try {
    const run = (async (): Promise<ConnectionCheckResult> => {
      switch (provider) {
        case "Twelve Data":
          return checkTwelveData(apiKeys, fetchImpl, nowMs);
        case "AllTick":
          return checkAllTick(apiKeys, fetchImpl);
        case "OANDA":
          return checkOanda(apiKeys, fetchImpl);
        case "MarketAux":
          return checkMarketAux(store, fetchImpl);
        case "FRED":
          return checkFred(store, fetchImpl);
        case "goldApi.dev":
          return checkGoldApi(apiKeys, fetchImpl);
        case "CoinGecko Demo":
          return checkCoinGecko(apiKeys, fetchImpl);
        case "Telegram":
          return checkTelegram(store, fetchImpl);
        default:
          return { ok: false, reason: "Nhóm cấu hình không xác định" };
      }
    })();
    return await withTimeout(run, timeoutMs);
  } catch (err) {
    return { ok: false, reason: describeError(err) };
  }
}
