/**
 * SRC-MAP lat 5 (thiet ke R3 §3.7) — Binance funding rate + open
 * interest (USD-M futures, API cong khai khong key), hien thi MO TA
 * trong tab Quyet dinh khi xem BTC/ETH/vang. Chi de tham khao boi
 * canh: KHONG vao diem so, cong an toan, canh bao hay lenh
 * (D-SRC-01/D-AI-02); dung lam dac trung mo hinh la N1 vong 3 +
 * D-AI-09 (AI-16), chua kich hoat.
 *
 * DIEU KHOAN (Founder chot 2026-12-13): hien thi truoc cho dung ca
 * nhan, thu xin giay phep thuong mai Binance dang trinh duyet song
 * song. TRUOC KHI BAN THUONG MAI phai co giay phep bang van ban
 * hoac go/gate phan hien thi nay — khong duoc de nguyen khi thu tien.
 *
 * Ngan sach request: poll 5 phut, 2 request/symbol (premiumIndex +
 * openInterest) cho BTCUSDT/ETHUSDT/XAUUSDT = 72 request/gio, rat
 * thap so voi gioi han IP Binance. Chi poll khi symbol lien quan
 * dang mo + live. 429/418 -> dung goi Binance 15 phut, an muc.
 *
 * Suy giam D-SRC-03: loi / timeout / du lieu sai dinh dang -> an
 * hang/muc, khong bia so, khong throw len engine, khong chan
 * Decision Engine / canh bao / lenh. Du lieu cu hon 15 phut thi an
 * (khong hien so cu nhu so moi).
 */

/** Chu ky poll (R3 §3.7 — 5 phut). */
export const BINANCE_FUNDING_POLL_INTERVAL_MS = 5 * 60_000;
/** Sau 429/418 dung goi Binance trong khoang nay (khong retry-storm). */
export const BINANCE_FUNDING_BACKOFF_MS = 15 * 60_000;
/** Du lieu cu hon muc nay thi an muc (3 ky poll khong thanh cong). */
export const BINANCE_FUNDING_STALE_MS = 15 * 60_000;
/**
 * Nguong funding cuc doan de hien dong mo ta (R3 §3.7 de xuat
 * |funding| >= 0,1%/ky; R4/R7 chot so cuoi tu du lieu that).
 * Don vi: phan tram moi ky funding.
 */
export const FUNDING_EXTREME_THRESHOLD_PCT = 0.1;

export const BINANCE_FUTURES_BASE = "https://fapi.binance.com";

/** Symbol futures hien thi; XAUUSDT loi thi chi an hang do. */
export const FUNDING_SYMBOLS = ["BTCUSDT", "ETHUSDT", "XAUUSDT"] as const;
export type FundingSymbol = (typeof FUNDING_SYMBOLS)[number];

/** Symbol app ma muc nay lien quan (vang xem qua XAUUSDT). */
export const FUNDING_VIEW_SYMBOLS = ["BTCUSDT", "ETHUSDT", "XAUUSD"] as const;

/** Mot hang funding/OI sau 1 lan poll thanh cong. */
export interface FundingRow {
  symbol: FundingSymbol;
  /** Funding rate moi ky, don vi % (co dau). */
  fundingRatePct: number;
  /** Thoi diem funding tiep theo (ms epoch); null khi API khong tra. */
  nextFundingTimeMs: number | null;
  /** Open interest (don vi coin co so); null khi endpoint loi rieng. */
  openInterest: number | null;
  /** Thoi diem poll thanh cong (ms). */
  polledAtMs: number;
}

export interface BinanceFundingDeps {
  /** Fetch tiem vao (Tauri fetch khi desktop, fetch thuong khi web). */
  fetchImpl: typeof fetch;
  /** Symbol dang mo (o hien thi) — ngoai danh sach thi khong poll. */
  wantedSymbols: () => string[];
  /** true khi symbol chay nguon live (khong phai demo). */
  isLive: (symbol: string) => boolean;
  /** Dong ho tiem vao de test; mac dinh Date.now. */
  now?: () => number;
}

/** Parse so tu JSON Binance (chuoi hoac so); null khi khong hop le. */
function parseNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Parse phan hoi premiumIndex 1 symbol:
 * { symbol, lastFundingRate: "0.00010000", nextFundingTime: 123, ... }
 * Tra null khi sai dinh dang (khong bia so).
 */
export function parsePremiumIndex(
  body: unknown,
): { fundingRatePct: number; nextFundingTimeMs: number | null } | null {
  if (body === null || typeof body !== "object") return null;
  const rec = body as Record<string, unknown>;
  const rate = parseNumber(rec["lastFundingRate"]);
  if (rate === null) return null;
  const next = parseNumber(rec["nextFundingTime"]);
  return {
    fundingRatePct: rate * 100,
    nextFundingTimeMs: next !== null && next > 0 ? next : null,
  };
}

/**
 * Parse phan hoi openInterest 1 symbol:
 * { symbol, openInterest: "12345.678", time: 123 }
 */
export function parseOpenInterest(body: unknown): number | null {
  if (body === null || typeof body !== "object") return null;
  const oi = parseNumber((body as Record<string, unknown>)["openInterest"]);
  return oi !== null && oi >= 0 ? oi : null;
}

/** Funding % co dau, 4 chu so thap phan: "+0,0100%" / "-0.0500%". */
export function formatFundingPct(pct: number, lang: "vi" | "en"): string {
  const body = Math.abs(pct).toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  });
  return `${pct > 0 ? "+" : pct < 0 ? "-" : ""}${body}%`;
}

/** Open interest gon: 1.234,56 / 1,234.56 (toi da 2 chu so thap phan). */
export function formatOpenInterest(value: number, lang: "vi" | "en"): string {
  return value.toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

class RateLimitedError extends Error {}

export class BinanceFundingService {
  private readonly deps: BinanceFundingDeps;
  private readonly now: () => number;
  private rows: FundingRow[] = [];
  private lastAttemptMs: number | null = null;
  private backoffUntilMs = 0;
  private inFlight = false;
  private disposed = false;

  constructor(deps: BinanceFundingDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  /**
   * Cac hang hien thi duoc; rong = an muc. Du lieu cu hon
   * BINANCE_FUNDING_STALE_MS thi an (khong hien so cu).
   */
  current(): FundingRow[] {
    if (this.rows.length === 0) return [];
    const newest = Math.max(...this.rows.map((r) => r.polledAtMs));
    if (this.now() - newest > BINANCE_FUNDING_STALE_MS) return [];
    return this.rows;
  }

  dispose(): void {
    this.disposed = true;
  }

  /**
   * Goi moi giay tu timer engine (mau spot-check): tu gate chu ky
   * 5 phut + backoff + dieu kien symbol. Khong throw.
   */
  async tick(): Promise<void> {
    if (this.disposed || this.inFlight) return;
    const now = this.now();
    if (now < this.backoffUntilMs) return;
    if (this.lastAttemptMs !== null && now - this.lastAttemptMs < BINANCE_FUNDING_POLL_INTERVAL_MS) {
      return;
    }
    const wanted = new Set(this.deps.wantedSymbols());
    const relevant = FUNDING_VIEW_SYMBOLS.some((s) => wanted.has(s) && this.deps.isLive(s));
    if (!relevant) return; // khong tieu ngan sach, poll ngay khi mo
    this.inFlight = true;
    // Danh dau ngan sach truoc khi fetch: loi cung dung toi ky sau.
    this.lastAttemptMs = now;
    try {
      const rows = await Promise.all(FUNDING_SYMBOLS.map((s) => this.fetchRow(s)));
      if (this.disposed) return;
      // Hang loi (null) bi bo — vd XAUUSDT khong co thi an hang do,
      // BTC/ETH van hien. Tat ca loi thi an muc.
      this.rows = rows.filter((r): r is FundingRow => r !== null);
    } catch (err) {
      if (err instanceof RateLimitedError) {
        this.backoffUntilMs = this.now() + BINANCE_FUNDING_BACKOFF_MS;
      }
      if (!this.disposed) this.rows = [];
    } finally {
      this.inFlight = false;
    }
  }

  private async fetchJson(url: string): Promise<unknown> {
    const res = await this.deps.fetchImpl(url);
    if (res.status === 429 || res.status === 418) throw new RateLimitedError();
    if (!res.ok) throw new Error(`binance http ${res.status}`);
    return (await res.json()) as unknown;
  }

  /**
   * 1 hang: premiumIndex bat buoc (loi -> bo hang, tru 429/418 nem
   * len de backoff toan muc); openInterest loi rieng thi hang van
   * hien funding voi OI null (khong bia so).
   */
  private async fetchRow(symbol: FundingSymbol): Promise<FundingRow | null> {
    let premium: ReturnType<typeof parsePremiumIndex>;
    try {
      premium = parsePremiumIndex(
        await this.fetchJson(`${BINANCE_FUTURES_BASE}/fapi/v1/premiumIndex?symbol=${symbol}`),
      );
    } catch (err) {
      if (err instanceof RateLimitedError) throw err;
      return null;
    }
    if (premium === null) return null;
    let openInterest: number | null = null;
    try {
      openInterest = parseOpenInterest(
        await this.fetchJson(`${BINANCE_FUTURES_BASE}/fapi/v1/openInterest?symbol=${symbol}`),
      );
    } catch (err) {
      if (err instanceof RateLimitedError) throw err;
      openInterest = null;
    }
    return {
      symbol,
      fundingRatePct: premium.fundingRatePct,
      nextFundingTimeMs: premium.nextFundingTimeMs,
      openInterest,
      polledAtMs: this.now(),
    };
  }
}
