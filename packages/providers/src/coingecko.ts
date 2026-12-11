import type {
  Candle,
  HistoryTimeframe,
  IMarketDataProvider,
  ObservableLike,
  ProviderStatus,
  Tick,
} from "@goldpulse/core";
import { createStatusSubject, fetchJson, type ApiKeyStore } from "./base.js";

export interface CoinGeckoProviderOptions {
  /**
   * Demo key mien phi (header `x-cg-demo-api-key`). Key la optional —
   * khong co key van chay keyless. Lay qua ApiKeyStore, khong hard-code.
   */
  apiKeyStore?: ApiKeyStore;
  symbols?: string[];
  /** Ban do ma: symbol cua app -> CoinGecko coin id. */
  coinIds?: Record<string, string>;
  restBase?: string;
  fetchImpl?: typeof fetch;
  /** Chu ky polling /simple/price (ms). Mac dinh 60s theo do tuoi du lieu Demo. */
  pollIntervalMs?: number;
}

const DEFAULT_SYMBOLS = ["BTCUSDT", "ETHUSDT"];
const DEFAULT_COIN_IDS: Record<string, string> = {
  BTCUSDT: "bitcoin",
  ETHUSDT: "ethereum",
  SOLUSDT: "solana",
  BNBUSDT: "binancecoin",
  XRPUSDT: "ripple",
  DOGEUSDT: "dogecoin",
  ADAUSDT: "cardano",
};
const DEFAULT_POLL_INTERVAL_MS = 60_000;

/**
 * CoinGecko — nguon tham chieu crypto (ADR-0005). Chi lam nguon doi chieu /
 * du phong cho Binance, KHONG thay Binance lam nguon crypto chinh.
 * - Latest: `GET /simple/price?ids=...&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true`.
 * - Lich su: `GET /coins/{id}/market_chart/range?vs_currency=usd&from=<unix>&to=<unix>`
 *   (prices [[ms, price], ...], total_volumes [[ms, vol], ...]).
 * - Gioi han Demo (mien phi): 10.000 calls/thang, 100 calls/phut, do tuoi
 *   du lieu 60s, lich su toi da 1 nam. Demo KHONG co quyen thuong mai;
 *   moi noi hien thi cong khai phai ghi attribution "Data provided by CoinGecko".
 * - subscribe() = polling /simple/price theo chu ky cau hinh duoc (mac dinh 60s).
 */
export class CoinGeckoProvider implements IMarketDataProvider {
  readonly id = "coingecko";
  private readonly subject = createStatusSubject();
  private readonly apiKeyStore: ApiKeyStore | null;
  private readonly configuredSymbols: string[];
  private readonly coinIds: Record<string, string>;
  private readonly restBase: string;
  private readonly fetchImpl: typeof fetch;
  private readonly pollIntervalMs: number;

  private cachedKey: string | null | undefined = undefined;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private currentSymbols: string[] = [];
  private currentOnTick: ((t: Tick) => void) | null = null;
  private everConnected = false;

  private lastLatencyMsValue = 0;
  private lastTickAtValue = 0;

  constructor(opts: CoinGeckoProviderOptions = {}) {
    this.restBase = opts.restBase ?? "https://api.coingecko.com/api/v3";
    if (!this.restBase.startsWith("https://")) {
      throw new Error("[coingecko] restBase phai bat dau bang https://");
    }
    this.apiKeyStore = opts.apiKeyStore ?? null;
    this.configuredSymbols = opts.symbols ?? [...DEFAULT_SYMBOLS];
    this.coinIds = { ...DEFAULT_COIN_IDS, ...(opts.coinIds ?? {}) };
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.pollIntervalMs = opts.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    if (this.pollIntervalMs <= 0) {
      throw new Error("[coingecko] pollIntervalMs phai > 0");
    }
  }

  get status$(): ObservableLike<ProviderStatus> {
    return this.subject.status$;
  }

  /** Do tre cua tick gan nhat (ms) — Date.now() - ts, toi thieu 0. */
  get lastLatencyMs(): number {
    return this.lastLatencyMsValue;
  }

  /** Timestamp (ms) cua tick gan nhat. */
  get lastTickAt(): number {
    return this.lastTickAtValue;
  }

  async symbols(): Promise<string[]> {
    return [...this.configuredSymbols];
  }

  private toCoinId(symbol: string): string {
    return this.coinIds[symbol.toUpperCase()] ?? symbol.toUpperCase().toLowerCase();
  }

  /**
   * Key Demo la optional: khong co store / khong co key thi chay
   * keyless. Doc lai store moi lan fetch de key vua luu o Cai dat
   * (keyless -> co key) co hieu luc ngay cho doi chieu (lat 2).
   */
  private async getKeyOptional(): Promise<string | null> {
    if (this.apiKeyStore === null) {
      this.cachedKey = null;
      return null;
    }
    try {
      const key = await this.apiKeyStore.getKey(this.id);
      this.cachedKey = key !== null && key.trim() !== "" ? key : null;
    } catch {
      this.cachedKey = null;
    }
    return this.cachedKey;
  }

  private async headers(): Promise<Record<string, string>> {
    const key = await this.getKeyOptional();
    return key === null ? {} : { "x-cg-demo-api-key": key };
  }

  /**
   * Kiem tra ket noi bang /ping. KHONG emit "connected" o day:
   * trang thai "connected" chi co nghia khi vong polling dau tien tra ve
   * gia that.
   */
  async connect(): Promise<void> {
    try {
      await fetchJson(this.fetchImpl, `${this.restBase}/ping`, {
        headers: await this.headers(),
      });
    } catch (err) {
      this.subject.emit("down");
      throw err;
    }
  }

  async serverTime(): Promise<number> {
    const first = this.configuredSymbols[0] ?? "BTCUSDT";
    const prices = await this.fetchSimplePrice([first]);
    const entry = prices[first];
    if (!entry || !Number.isFinite(entry.ts)) {
      throw new Error("[coingecko] Phuong thuc /simple/price tra ve khong hop le");
    }
    return entry.ts;
  }

  /**
   * Gia spot + thay doi 24 gio cho doi chieu nguon (SRC-MAP lat 2,
   * R3 §3.4): 1 request /simple/price cho tat ca symbol truyen vao.
   * Be mat nho nhat tren fetchSimplePrice, khong doi interface
   * provider. Throw khi loi mang / 429 — driver tu suy giam.
   * change24hPct null khi API khong tra usd_24h_change (khong bia).
   */
  async fetchSpot(
    symbols: string[],
  ): Promise<Record<string, { price: number; ts: number; change24hPct: number | null }>> {
    return this.fetchSimplePrice(symbols);
  }

  private async fetchSimplePrice(
    symbols: string[],
  ): Promise<Record<string, { price: number; ts: number; change24hPct: number | null }>> {
    const ids = symbols.map((s) => this.toCoinId(s)).join(",");
    const url =
      `${this.restBase}/simple/price?ids=${encodeURIComponent(ids)}` +
      `&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true`;
    // retries: 0 — ngan sach doi chieu 12 request/gio (SRC-MAP lat 2);
    // loi/429 thi driver an dong doi chieu va cho ky poll sau, khong
    // thu lai ngay de khong vuot han muc nha cung cap.
    const data = await fetchJson(
      this.fetchImpl,
      url,
      { headers: await this.headers() },
      { retries: 0 },
    );
    const out: Record<string, { price: number; ts: number; change24hPct: number | null }> = {};
    for (const symbol of symbols) {
      const row = (
        data as Record<
          string,
          { usd?: unknown; usd_24h_change?: unknown; last_updated_at?: unknown } | null
        >
      )[this.toCoinId(symbol)];
      if (!row || typeof row !== "object") continue;
      const price = Number(row.usd);
      const updatedSec = Number(row.last_updated_at);
      const change24h = Number(row.usd_24h_change);
      out[symbol] = {
        price,
        ts: Number.isFinite(updatedSec) ? updatedSec * 1000 : Date.now(),
        change24hPct: Number.isFinite(change24h) ? change24h : null,
      };
    }
    return out;
  }

  async history(symbol: string, tf: HistoryTimeframe, from: number, to: number): Promise<Candle[]> {
    const fromSec = Math.floor(from / 1000);
    const toSec = Math.floor(to / 1000);
    const url =
      `${this.restBase}/coins/${encodeURIComponent(this.toCoinId(symbol))}/market_chart/range` +
      `?vs_currency=usd&from=${fromSec}&to=${toSec}`;
    const data = await fetchJson(this.fetchImpl, url, { headers: await this.headers() });
    const obj = data as {
      prices?: unknown;
      total_volumes?: unknown;
    } | null;
    const prices = obj?.prices;
    if (!Array.isArray(prices)) {
      throw new Error("[coingecko] Phuong thuc /market_chart/range tra ve khong hop le");
    }
    const volumes = Array.isArray(obj?.total_volumes) ? (obj.total_volumes as unknown[]) : [];
    // Bucket cac diem gia theo khung (moc mo bucket UTC) — V11-1b §2.2:
    // 1 call/range bat ke khung, khong ton them credit.
    const bucketMs =
      tf === "1m" ? 60_000 : tf === "1h" ? 3_600_000 : tf === "4h" ? 4 * 3_600_000 : 86_400_000;
    const buckets = new Map<number, { o: number; h: number; l: number; c: number; v: number }>();
    prices.forEach((point, i) => {
      const p = point as unknown[];
      const ts = Number(p[0]);
      const price = Number(p[1]);
      if (!Number.isFinite(ts) || !Number.isFinite(price)) return;
      const bucketTs = Math.floor(ts / bucketMs) * bucketMs;
      const volPoint = volumes[i] as unknown[] | undefined;
      const vol = volPoint ? Number(volPoint[1]) : 0;
      const b = buckets.get(bucketTs);
      if (!b) {
        buckets.set(bucketTs, {
          o: price,
          h: price,
          l: price,
          c: price,
          v: Number.isFinite(vol) ? vol : 0,
        });
      } else {
        b.h = Math.max(b.h, price);
        b.l = Math.min(b.l, price);
        b.c = price;
        // total_volumes cua CoinGecko la volume TICH LUY 24h tai moi diem,
        // KHONG phai volume cua tung phut — khong duoc cong don. v cua nen
        // lay gia tri cua diem CUOI trong bucket (volume 24h tai thoi diem
        // dong nen), chi de tham chieu, khong dung lam volume giao dich M1.
        if (Number.isFinite(vol)) b.v = vol;
      }
    });
    const candles = [...buckets.entries()]
      .map(([ts, b]) => ({ ts, ...b, closed: true }) satisfies Candle)
      .sort((a, b) => a.ts - b.ts);
    return candles.filter((c) => c.ts >= from && c.ts <= to);
  }

  subscribe(symbols: string[], onTick: (t: Tick) => void): () => void {
    this.stopPolling();
    this.polling = true;
    this.everConnected = false;
    this.currentSymbols = [...symbols];
    this.currentOnTick = onTick;
    void this.pollOnce();
    this.pollTimer = setInterval(() => {
      void this.pollOnce();
    }, this.pollIntervalMs);
    return () => this.unsubscribe();
  }

  private async pollOnce(): Promise<void> {
    if (!this.polling) return;
    try {
      const prices = await this.fetchSimplePrice(this.currentSymbols);
      if (!this.polling) return;
      if (!this.everConnected) {
        this.everConnected = true;
        this.subject.emit("connected");
      }
      for (const symbol of this.currentSymbols) {
        const entry = prices[symbol];
        if (!entry || !Number.isFinite(entry.price)) continue;
        this.lastTickAtValue = entry.ts;
        this.lastLatencyMsValue = Math.max(0, Date.now() - entry.ts);
        this.currentOnTick?.({ symbol, ts: entry.ts, last: entry.price });
      }
    } catch {
      if (!this.polling) return;
      // Poll loi: bao reconnecting, vong poll tiep theo se thu lai.
      this.subject.emit("reconnecting");
    }
  }

  private stopPolling(): void {
    this.polling = false;
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  unsubscribe(): void {
    this.stopPolling();
    this.currentOnTick = null;
    this.currentSymbols = [];
  }
}
