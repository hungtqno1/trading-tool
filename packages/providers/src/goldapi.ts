import type {
  Candle,
  HistoryTimeframe,
  IMarketDataProvider,
  ObservableLike,
  ProviderStatus,
  Tick,
} from "@goldpulse/core";
import { createStatusSubject, fetchJson, type ApiKeyStore } from "./base.js";

export interface GoldApiProviderOptions {
  /** Lay key mien phi tu noi luu tru an toan. Bat buoc — moi request deu can key. */
  apiKeyStore?: ApiKeyStore;
  symbols?: string[];
  /** Ban do ma: symbol cua app -> { metal, currency } cua goldapi.dev. */
  metals?: Record<string, { metal: string; currency: string }>;
  restBase?: string;
  fetchImpl?: typeof fetch;
  /** Chu ky polling gia (ms). Mac dinh 60s. */
  pollIntervalMs?: number;
}

const DEFAULT_SYMBOLS = ["XAUUSD"];
const DEFAULT_METALS: Record<string, { metal: string; currency: string }> = {
  XAUUSD: { metal: "XAU", currency: "USD" },
  XAGUSD: { metal: "XAG", currency: "USD" },
};
const DEFAULT_POLL_INTERVAL_MS = 60_000;
const MISSING_KEY_MESSAGE =
  "[goldapi] Chua cau hinh API key goldapi.dev (luu qua Windows Credential Manager / cau hinh app)";

/**
 * goldapi.dev — nguon tham chieu vang (ADR-0005). Chi lam nguon doi chieu /
 * du phong cho Twelve Data, KHONG thay Twelve Data lam nguon vang chinh.
 * - Gia spot: `GET /api/v1/price/XAU/USD` (tra them gia/gram, updatedAt),
 *   bat buoc header `X-API-Key` (key mien phi).
 * - Free: 100 requests/gio, gia spot live, 5 kim loai. Voi 1 symbol poll
 *   60s = 60 request/gio (vua du); 2 symbol poll 60s = 120 request/gio
 *   (VUOT free) — khi dung 2 symbol phai tang pollIntervalMs len >= 120s.
 * - KHONG co daily history/OHLC tren goi free: history() throw loi ro rang,
 *   khong bia nen.
 * - Free cho phep dung thuong mai voi dieu kien hien thi link toi
 *   goldapi.dev gan cho hien thi gia.
 * - subscribe() = polling theo chu ky cau hinh duoc (mac dinh 60s).
 */
export class GoldApiProvider implements IMarketDataProvider {
  readonly id = "goldapi";
  private readonly subject = createStatusSubject();
  private readonly apiKeyStore: ApiKeyStore | null;
  private readonly configuredSymbols: string[];
  private readonly metals: Record<string, { metal: string; currency: string }>;
  private readonly restBase: string;
  private readonly fetchImpl: typeof fetch;
  private readonly pollIntervalMs: number;

  private cachedKey: string | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private currentSymbols: string[] = [];
  private currentOnTick: ((t: Tick) => void) | null = null;
  private everConnected = false;

  private lastLatencyMsValue = 0;
  private lastTickAtValue = 0;

  constructor(opts: GoldApiProviderOptions = {}) {
    this.restBase = opts.restBase ?? "https://goldapi.dev/api/v1";
    if (!this.restBase.startsWith("https://")) {
      throw new Error("[goldapi] restBase phai bat dau bang https://");
    }
    this.apiKeyStore = opts.apiKeyStore ?? null;
    this.configuredSymbols = opts.symbols ?? [...DEFAULT_SYMBOLS];
    this.metals = { ...DEFAULT_METALS, ...(opts.metals ?? {}) };
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.pollIntervalMs = opts.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    if (this.pollIntervalMs <= 0) {
      throw new Error("[goldapi] pollIntervalMs phai > 0");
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

  private toMetal(symbol: string): { metal: string; currency: string } {
    const s = symbol.toUpperCase();
    return this.metals[s] ?? { metal: s.slice(0, 3), currency: s.slice(3) };
  }

  /**
   * Lay key tu store; null/rong thi throw loi ro rang, KHONG kem key.
   * Doc lai store moi lan fetch (khong dung cache) de key vua doi o
   * Cai dat co hieu luc ngay cho doi chieu spot (SRC-MAP lat 2);
   * cachedKey chi de subscribe() kiem tra da connect() chua.
   */
  private async getKey(): Promise<string> {
    if (this.apiKeyStore === null) {
      if (this.cachedKey !== null) return this.cachedKey;
      throw new Error(MISSING_KEY_MESSAGE);
    }
    const key = await this.apiKeyStore.getKey(this.id);
    if (key === null || key.trim() === "") throw new Error(MISSING_KEY_MESSAGE);
    this.cachedKey = key;
    return key;
  }

  /**
   * Kiem tra key va luu vao bo nho. KHONG emit "connected" o day:
   * trang thai "connected" chi co nghia khi vong polling dau tien tra ve
   * gia that. Phai goi connect() truoc khi subscribe() vi subscribe()
   * la ham dong bo khong the await ApiKeyStore.
   */
  async connect(): Promise<void> {
    try {
      this.cachedKey = await this.getKey();
    } catch (err) {
      this.cachedKey = null;
      this.subject.emit("down");
      throw err;
    }
  }

  /**
   * Gia spot 1 symbol cho doi chieu nguon (SRC-MAP lat 2, R3 §3.3):
   * be mat nho nhat tren fetchPrice, khong doi interface provider.
   * Throw khi thieu key / loi mang / 429 — driver tu suy giam.
   */
  async fetchSpot(symbol: string): Promise<{ price: number; ts: number }> {
    return this.fetchPrice(symbol);
  }

  /** Gia spot 1 symbol: { price, ts (ms) }. timestamp API tra giay. */
  private async fetchPrice(symbol: string): Promise<{ price: number; ts: number }> {
    const key = await this.getKey();
    const { metal, currency } = this.toMetal(symbol);
    const url = `${this.restBase}/price/${encodeURIComponent(metal)}/${encodeURIComponent(currency)}`;
    // retries: 0 — ngan sach Free 100 request/gio (SRC-MAP lat 2);
    // loi/429 thi driver an dong doi chieu va cho ky poll sau, khong
    // thu lai ngay de khong vuot han muc nha cung cap.
    const data = await fetchJson(
      this.fetchImpl,
      url,
      { headers: { "X-API-Key": key } },
      { retries: 0 },
    );
    const obj = data as { price?: unknown; timestamp?: unknown } | null;
    const price = Number(obj?.price);
    const tsSec = Number(obj?.timestamp);
    if (!Number.isFinite(price)) {
      throw new Error("[goldapi] Phuong thuc /price tra ve khong hop le");
    }
    return { price, ts: Number.isFinite(tsSec) ? tsSec * 1000 : Date.now() };
  }

  async serverTime(): Promise<number> {
    const { ts } = await this.fetchPrice(this.configuredSymbols[0] ?? "XAUUSD");
    return ts;
  }

  async history(
    _symbol: string,
    _tf: HistoryTimeframe,
    _from: number,
    _to: number,
  ): Promise<Candle[]> {
    throw new Error(
      "[goldapi] Goi free khong ho tro lich su OHLC (history) — goldapi.dev chi co gia spot live tren goi mien phi, khong bia nen",
    );
  }

  subscribe(symbols: string[], onTick: (t: Tick) => void): () => void {
    if (this.cachedKey === null) throw new Error(MISSING_KEY_MESSAGE);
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
      const results = await Promise.all(
        this.currentSymbols.map(async (symbol) => ({
          symbol,
          ...(await this.fetchPrice(symbol)),
        })),
      );
      if (!this.polling) return;
      if (!this.everConnected) {
        this.everConnected = true;
        this.subject.emit("connected");
      }
      for (const { symbol, price, ts } of results) {
        this.lastTickAtValue = ts;
        this.lastLatencyMsValue = Math.max(0, Date.now() - ts);
        this.currentOnTick?.({ symbol, ts, last: price });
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
