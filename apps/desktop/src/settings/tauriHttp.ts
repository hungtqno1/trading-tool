/**
 * Fetch qua lenh Tauri `http_fetch` (Rust, reqwest) — HOTFIX #2, CORS
 * (ADR-0031).
 *
 * AllTick (quote.alltick.co) va FRED (api.stlouisfed.org) KHONG tra
 * header Access-Control-Allow-Origin nen WebView2 chan moi fetch tu
 * frontend toi 2 host nay (da kiem chung bang curl co Origin);
 * MarketAux + Binance vision CO ACAO:* nen fetch trinh duyet van
 * duoc. Duong Rust khong chiu CORS vi no chay ngoai webview.
 *
 * Su dung: connectionCheck.ts dung fetch nay khi chay trong Tauri
 * that, giu fetch trinh duyet lam fallback cho ban web demo.
 * URL ngoai allowlist bi chan NGAY o day (truoc khi invoke) va
 * Rust kiem tra lai — 2 lop. Loi KHONG bao gom URL (URL co the
 * chua key). Body chi ho tro string (cac provider chi gui JSON
 * string); body lon hon gioi han phia Rust (1 MB) thi lenh Rust
 * tu choi.
 */

import { defaultInvoke, type TauriInvokeFn } from "../credentials/tauriCredentialStore.js";

/** Ten lenh Rust o apps/desktop/src-tauri/src/main.rs. */
export const TAURI_HTTP_COMMAND = "http_fetch";

/** Gioi han body tra ve phia Rust (1 MB) — cac lan kiem tra tra JSON nho. */
export const TAURI_HTTP_MAX_BODY_BYTES = 1_048_576;

/**
 * Host duoc phep goi qua http_fetch — phai khop 16 host trong CSP
 * connect-src (tauri.conf.json co 17 origin vi quote.alltick.co co
 * ca https + wss) va HTTP_FETCH_ALLOWED_HOSTS o main.rs. Them host
 * moi phai sua ca ba cho; test tauriHttp.test.ts doc thang
 * tauri.conf.json va bat lech.
 */
export const TAURI_HTTP_ALLOWED_HOSTS: readonly string[] = [
  "api.twelvedata.com",
  "ws.twelvedata.com",
  "quote.alltick.co",
  "api-fxpractice.oanda.com",
  "stream-fxpractice.oanda.com",
  "api-fxtrade.oanda.com",
  "stream-fxtrade.oanda.com",
  "api.marketaux.com",
  "api.stlouisfed.org",
  "goldapi.dev",
  "api.coingecko.com",
  "api.telegram.org",
  "data-api.binance.vision",
  "data-stream.binance.vision",
  "fapi.binance.com",
  "api.frankfurter.dev",
  "api.fxmacrodata.com",
];

/** true khi URL la https va host nam trong allowlist. */
export function isTauriHttpUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    (url.port === "" || url.port === "443") &&
    TAURI_HTTP_ALLOWED_HOSTS.includes(url.hostname)
  );
}

export interface TauriHttpResponse {
  status: number;
  body: string;
}

function normalizeHeaders(init?: RequestInit): Array<[string, string]> {
  const headers = init?.headers;
  if (headers === undefined) return [];
  if (headers instanceof Headers) return [...headers.entries()];
  if (Array.isArray(headers)) {
    return headers.map(([k, v]) => [k, v] as [string, string]);
  }
  return Object.entries(headers);
}

function toRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  throw new TypeError("tauri fetch chi ho tro URL dang chuoi");
}

/**
 * Tao fetch di qua Rust. URL ngoai allowlist -> throw TypeError TRUOC
 * khi invoke (Rust cung kiem tra lai). Phan hoi sai dinh dang ->
 * throw Error. Loi tu invoke (mang loi / host bi chan / qua timeout
 * 10s) truyen thang len tren de fetchJson / describeError xu ly nhu
 * loi fetch binh thuong.
 */
export function createTauriFetch(invokeFn: TauriInvokeFn = defaultInvoke): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = toRequestUrl(input);
    if (!isTauriHttpUrl(url)) {
      throw new TypeError("tauri fetch: host khong nam trong allowlist");
    }
    const method = init?.method ?? "GET";
    let body: string | undefined;
    if (init?.body !== undefined && init.body !== null) {
      if (typeof init.body !== "string") {
        throw new TypeError("tauri fetch: body chi ho tro string");
      }
      body = init.body;
    }
    const result = (await invokeFn(TAURI_HTTP_COMMAND, {
      req: { method, url, headers: normalizeHeaders(init), body },
    })) as TauriHttpResponse | null;
    if (
      result === null ||
      typeof result !== "object" ||
      typeof result.status !== "number" ||
      typeof result.body !== "string"
    ) {
      throw new Error("tauri fetch: phan hoi khong hop le");
    }
    return new Response(result.body, { status: result.status, headers: new Headers() });
  }) as typeof fetch;
}
