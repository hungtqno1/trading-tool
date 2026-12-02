import type {
  Candle,
  HistoryTimeframe,
  IMarketDataProvider,
  ObservableLike,
  ProviderStatus,
  Tick,
  VolumeKind,
} from "@goldpulse/core";
import { createStatusSubject, fetchJson, nextBackoffDelayMs, type ApiKeyStore } from "./base.js";

export interface OandaProviderOptions {
  /** Lay token tu noi luu tru an toan. Khong truyen thi moi thao tac mang deu bao loi thieu key. */
  apiKeyStore?: ApiKeyStore;
  /**
   * AccountID OANDA dang `XXX-XXX-XXXXXXX-XXX`. Bat buoc cho pricing /
   * pricing stream, KHONG can cho candles. Truyen qua config, khong hard-code.
   */
  accountId?: string;
  symbols?: string[];
  /** Ban do ma: symbol cua app -> instrument OANDA. */
  instruments?: Record<string, string>;
  restBase?: string;
  streamBase?: string;
  fetchImpl?: typeof fetch;
}

const DEFAULT_SYMBOLS = ["XAUUSD", "XAGUSD", "EURUSD", "GBPUSD"];
const DEFAULT_INSTRUMENTS: Record<string, string> = {
  XAUUSD: "XAU_USD",
  XAGUSD: "XAG_USD",
  EURUSD: "EUR_USD",
  GBPUSD: "GBP_USD",
  USDJPY: "USD_JPY",
};
const MAX_CANDLES_PER_REQUEST = 5000;
const MAX_HISTORY_PAGES = 20;
const MISSING_KEY_MESSAGE =
  "[oanda] Chua cau hinh API key OANDA (luu qua Windows Credential Manager / cau hinh app)";
const MISSING_ACCOUNT_MESSAGE =
  "[oanda] Chua cau hinh accountID OANDA (dang XXX-XXX-XXXXXXX-XXX) — can cho pricing stream";

/**
 * OANDA v20 — nguon vang/forex (doc muc 6, ADR-0005). Chi dung endpoint
 * market data, KHONG goi order endpoints.
 * - Candles: `GET /v3/instruments/{instrument}/candles` (khong can accountID),
 *   granularity M1, price=B (vang dung bid theo thiet ke), count toi da 5.000.
 *   Chi nen `complete=true` moi dung cho tin hieu (closed = complete).
 * - Pricing snapshot: `GET /v3/accounts/{accountID}/pricing`.
 * - Pricing stream: `GET /v3/accounts/{accountID}/pricing/stream` — HTTP
 *   chunked, JSON tung dong, KHONG phai WebSocket (doc bang fetch +
 *   ReadableStream reader); toi da 4 gia/giay/ma, heartbeat 5s.
 * - Mac dinh dung practice environment (mien phi, khong can nap tien);
 *   doi restBase/streamBase sang api-fxtrade / stream-fxtrade cho live.
 * - Chuoi instrument vang `XAU_USD` CHUA XAC MINH trong docs API (suy ra tu
 *   quy uoc `BASE_QUOTE`); crypto qua v20 chua chac chan — OANDA chi lam
 *   nguon vang/forex, KHONG coi la nguon crypto chinh.
 */
export class OandaProvider implements IMarketDataProvider {
  readonly id = "oanda";
  /**
   * V11-1 (A3): volume OANDA la so luot tick trong nen (tick volume),
   * khong phai khoi luong giao dich that. OANDA da bo khoi duong
   * du lieu v1.1 (R6 01/12) — adapter van nam trong repo, chi khong
   * dung khi chua nhap key; tick OANDA mang bid/ask that nen spread
   * tinh duoc khi dung lai.
   */
  readonly volumeKind: VolumeKind = "tick";
  private readonly subject = createStatusSubject();
  private readonly apiKeyStore: ApiKeyStore | null;
  private readonly accountId: string | null;
  private readonly configuredSymbols: string[];
  private readonly instruments: Record<string, string>;
  private readonly instrumentToSymbol: Record<string, string>;
  private readonly restBase: string;
  private readonly streamBase: string;
  private readonly fetchImpl: typeof fetch;

  private cachedKey: string | null = null;
  private abortController: AbortController | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private unsubscribed = false;
  private currentSymbols: string[] = [];
  private currentOnTick: ((t: Tick) => void) | null = null;
  private streamGeneration = 0;

  private lastLatencyMsValue = 0;
  private lastTickAtValue = 0;

  constructor(opts: OandaProviderOptions = {}) {
    this.restBase = opts.restBase ?? "https://api-fxpractice.oanda.com";
    this.streamBase = opts.streamBase ?? "https://stream-fxpractice.oanda.com";
    if (!this.restBase.startsWith("https://")) {
      throw new Error("[oanda] restBase phai bat dau bang https://");
    }
    if (!this.streamBase.startsWith("https://")) {
      throw new Error("[oanda] streamBase phai bat dau bang https://");
    }
    this.apiKeyStore = opts.apiKeyStore ?? null;
    this.accountId = opts.accountId ?? null;
    this.configuredSymbols = opts.symbols ?? [...DEFAULT_SYMBOLS];
    this.instruments = { ...DEFAULT_INSTRUMENTS, ...(opts.instruments ?? {}) };
    this.instrumentToSymbol = {};
    for (const [symbol, inst] of Object.entries(this.instruments)) {
      this.instrumentToSymbol[inst] = symbol;
    }
    this.fetchImpl = opts.fetchImpl ?? fetch;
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

  private toInstrument(symbol: string): string {
    const s = symbol.toUpperCase();
    return this.instruments[s] ?? `${s.slice(0, 3)}_${s.slice(3)}`;
  }

  private fromInstrument(instrument: string): string {
    return this.instrumentToSymbol[instrument] ?? instrument.replace("_", "").toUpperCase();
  }

  /** Lay key tu store (dung cache neu co); null/rong thi throw loi ro rang, KHONG kem key. */
  private async getKey(): Promise<string> {
    if (this.cachedKey !== null) return this.cachedKey;
    if (this.apiKeyStore === null) throw new Error(MISSING_KEY_MESSAGE);
    const key = await this.apiKeyStore.getKey(this.id);
    if (key === null || key.trim() === "") throw new Error(MISSING_KEY_MESSAGE);
    return key;
  }

  /**
   * Kiem tra key va luu vao bo nho. KHONG emit "connected" o day:
   * trang thai "connected" chi co nghia khi pricing stream that mo.
   * Phai goi connect() truoc khi subscribe() vi subscribe() la ham
   * dong bo khong the await ApiKeyStore.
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

  private authHeaders(key: string): Record<string, string> {
    return { Authorization: `Bearer ${key}` };
  }

  private toIso(ms: number): string {
    return new Date(ms).toISOString();
  }

  async history(symbol: string, tf: HistoryTimeframe, from: number, to: number): Promise<Candle[]> {
    // V11-1b §2.2: OANDA da bo (khong dau tu them) — chi M1, khung khac throw ro.
    if (tf !== "1m") {
      throw new Error(`[oanda] Khong ho tro lich su khung "${tf}" — OANDA da ngung su dung`);
    }
    const key = await this.getKey();
    const instrument = this.toInstrument(symbol);
    const out: Candle[] = [];
    let pageFrom = from;
    for (let page = 0; page < MAX_HISTORY_PAGES; page += 1) {
      const count = Math.min(
        MAX_CANDLES_PER_REQUEST,
        Math.max(1, Math.ceil((to - pageFrom) / 60_000) + 1),
      );
      const url =
        `${this.restBase}/v3/instruments/${encodeURIComponent(instrument)}/candles` +
        `?granularity=M1&price=B&count=${count}` +
        `&from=${encodeURIComponent(this.toIso(pageFrom))}` +
        `&to=${encodeURIComponent(this.toIso(to))}`;
      const data = await fetchJson(this.fetchImpl, url, { headers: this.authHeaders(key) });
      const candles = (data as { candles?: unknown } | null)?.candles;
      if (!Array.isArray(candles) || candles.length === 0) break;
      const mapped = candles.map((row) => {
        const r = row as {
          time?: unknown;
          volume?: unknown;
          complete?: unknown;
          bid?: { o?: unknown; h?: unknown; l?: unknown; c?: unknown };
        };
        const bid = r.bid ?? {};
        return {
          ts: Date.parse(String(r.time ?? "")),
          o: parseFloat(String(bid.o ?? "NaN")),
          h: parseFloat(String(bid.h ?? "NaN")),
          l: parseFloat(String(bid.l ?? "NaN")),
          c: parseFloat(String(bid.c ?? "NaN")),
          v: r.volume === undefined || r.volume === null ? 0 : Number(r.volume),
          closed: r.complete === true,
          // V11-1 (A3): volume OANDA la so luot tick.
          volumeKind: "tick",
        } satisfies Candle;
      });
      out.push(...mapped);
      const lastTs = mapped[mapped.length - 1]?.ts ?? Number.NaN;
      if (!Number.isFinite(lastTs) || lastTs >= to) break;
      pageFrom = lastTs + 1;
    }
    out.sort((a, b) => a.ts - b.ts);
    return out.filter((c) => Number.isFinite(c.ts) && c.ts >= from && c.ts <= to);
  }

  /** Gio server qua nen M1 moi nhat (khong can accountID). */
  async serverTime(): Promise<number> {
    const key = await this.getKey();
    const instrument = this.toInstrument(this.configuredSymbols[0] ?? "XAUUSD");
    const url =
      `${this.restBase}/v3/instruments/${encodeURIComponent(instrument)}/candles` +
      `?granularity=M1&price=B&count=1`;
    const data = await fetchJson(this.fetchImpl, url, { headers: this.authHeaders(key) });
    const candles = (data as { candles?: unknown } | null)?.candles;
    const first = Array.isArray(candles) ? candles[0] : undefined;
    const ms = Date.parse(String((first as { time?: unknown } | undefined)?.time ?? ""));
    if (!Number.isFinite(ms)) {
      throw new Error("[oanda] Phuong thuc /v3/instruments/.../candles tra ve khong hop le");
    }
    return ms;
  }

  subscribe(symbols: string[], onTick: (t: Tick) => void): () => void {
    if (this.cachedKey === null) throw new Error(MISSING_KEY_MESSAGE);
    if (this.accountId === null) throw new Error(MISSING_ACCOUNT_MESSAGE);
    this.unsubscribeCurrent();
    this.unsubscribed = false;
    this.currentSymbols = [...symbols];
    this.currentOnTick = onTick;
    this.reconnectAttempt = 0;
    void this.runStream();
    return () => this.unsubscribe();
  }

  /** Mo pricing stream (HTTP chunked). Ket noi mo thanh cong thi emit "connected". */
  private async runStream(): Promise<void> {
    const generation = ++this.streamGeneration;
    const key = this.cachedKey;
    const accountId = this.accountId;
    if (key === null || accountId === null) return;
    const instruments = this.currentSymbols.map((s) => this.toInstrument(s)).join(",");
    const url =
      `${this.streamBase}/v3/accounts/${encodeURIComponent(accountId)}/pricing/stream` +
      `?instruments=${encodeURIComponent(instruments)}`;
    const controller = new AbortController();
    this.abortController = controller;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        headers: { ...this.authHeaders(key), Accept: "application/json" },
        signal: controller.signal,
      });
    } catch (err) {
      if (this.unsubscribed || generation !== this.streamGeneration) return;
      if (err instanceof Error && err.name === "AbortError") return;
      this.handleStreamDown();
      return;
    }
    if (!res.ok || res.body === null) {
      if (this.unsubscribed || generation !== this.streamGeneration) return;
      this.handleStreamDown();
      return;
    }
    this.reconnectAttempt = 0;
    this.subject.emit("connected");
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (this.unsubscribed || generation !== this.streamGeneration) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) this.handleStreamLine(line);
      }
      buffer += decoder.decode();
      if (buffer.trim() !== "") this.handleStreamLine(buffer);
    } catch {
      // Doc stream loi: roi xuong handleStreamDown ben duoi.
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // Bo qua.
      }
    }
    if (this.unsubscribed || generation !== this.streamGeneration) return;
    this.handleStreamDown();
  }

  private handleStreamLine(line: string): void {
    const trimmed = line.trim();
    if (trimmed === "") return;
    try {
      const parsed = JSON.parse(trimmed) as {
        type?: unknown;
        instrument?: unknown;
        time?: unknown;
        bids?: Array<{ price?: unknown }>;
        asks?: Array<{ price?: unknown }>;
      };
      if (parsed.type !== "PRICE") return; // HEARTBEAT (5s) va cac loai khac: bo qua.
      const bid = parsed.bids?.[0]?.price;
      const ask = parsed.asks?.[0]?.price;
      const bidNum = bid === undefined ? Number.NaN : parseFloat(String(bid));
      const askNum = ask === undefined ? Number.NaN : parseFloat(String(ask));
      const last =
        Number.isFinite(bidNum) && Number.isFinite(askNum)
          ? (bidNum + askNum) / 2
          : Number.isFinite(bidNum)
            ? bidNum
            : askNum;
      if (!Number.isFinite(last)) return;
      const ts = Date.parse(String(parsed.time ?? ""));
      if (!Number.isFinite(ts)) return;
      this.lastTickAtValue = ts;
      this.lastLatencyMsValue = Math.max(0, Date.now() - ts);
      const tick: Tick = {
        symbol: this.fromInstrument(String(parsed.instrument ?? "")),
        ts,
        last,
      };
      if (Number.isFinite(bidNum)) tick.bid = bidNum;
      if (Number.isFinite(askNum)) tick.ask = askNum;
      this.currentOnTick?.(tick);
    } catch {
      // Dong JSON loi: bo qua, khong crash.
    }
  }

  private handleStreamDown(): void {
    if (this.unsubscribed || this.reconnectTimer !== null) return;
    this.subject.emit("reconnecting");
    const delay = nextBackoffDelayMs(this.reconnectAttempt);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.unsubscribed) return;
      void this.runStream();
    }, delay);
  }

  private unsubscribeCurrent(): void {
    this.unsubscribed = true;
    this.streamGeneration += 1;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.abortController !== null) {
      try {
        this.abortController.abort();
      } catch {
        // Bo qua loi khi huy stream.
      }
      this.abortController = null;
    }
  }

  unsubscribe(): void {
    this.unsubscribeCurrent();
    this.currentOnTick = null;
    this.currentSymbols = [];
  }
}
