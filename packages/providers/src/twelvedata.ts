import type {
  Candle,
  HistoryTimeframe,
  IMarketDataProvider,
  ObservableLike,
  ProviderStatus,
  Tick,
  VolumeKind,
} from "@goldpulse/core";
import {
  createStatusSubject,
  defaultWebSocketFactory,
  fetchJson,
  HttpError,
  nextBackoffDelayMs,
  type ApiKeyStore,
  type WebSocketFactory,
} from "./base.js";

export interface TwelveDataProviderOptions {
  /** Lay key tu noi luu tru an toan. Khong truyen thi moi thao tac mang deu bao loi thieu key. */
  apiKeyStore?: ApiKeyStore;
  symbols?: string[];
  restBase?: string;
  wsBase?: string;
  fetchImpl?: typeof fetch;
  webSocketFactory?: WebSocketFactory;
}

const DEFAULT_SYMBOLS = ["XAUUSD", "XAGUSD"];
const HEARTBEAT_MS = 10_000;
/** So nen toi da 1 call /time_series (gioi han API). */
const MAX_OUTPUTSIZE_PER_CALL = 5000;
const MISSING_KEY_MESSAGE =
  "[twelvedata] Chua cau hinh API key Twelve Data (luu qua Windows Credential Manager / cau hinh app)";

/** Map khung history -> interval cua Twelve Data /time_series. */
const INTERVAL_BY_TF: Record<HistoryTimeframe, string> = {
  "1m": "1min",
  "1h": "1h",
  "4h": "4h",
  "1day": "1day",
};

/** Do dai 1 nen theo khung history, tinh bang ms. */
const TF_MS: Record<HistoryTimeframe, number> = {
  "1m": 60_000,
  "1h": 3_600_000,
  "4h": 4 * 3_600_000,
  "1day": 86_400_000,
};

/** XAUUSD -> "XAU/USD", EURUSD -> "EUR/USD". */
function toApiSymbol(symbol: string): string {
  const s = symbol.toUpperCase();
  return `${s.slice(0, 3)}/${s.slice(3)}`;
}

/** "XAU/USD" -> "XAUUSD". */
function fromApiSymbol(apiSymbol: string): string {
  return apiSymbol.replace("/", "").toUpperCase();
}

/** "YYYY-MM-DD HH:MM:SS" (UTC) -> epoch ms. */
function parseTwelveDataDatetime(datetime: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(datetime);
  if (!m) return Number.NaN;
  const [, y, mo, d, h, mi, s] = m as unknown as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  return Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
}

/** epoch ms -> "YYYY-MM-DD HH:MM:SS" (UTC) cho start_date/end_date (D-26). */
function toTwelveDataDatetime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
  );
}

/**
 * So huu han tu gia tri response (number hoac chuoi so — /quote tra
 * so dang chuoi). Tra null khi khong phai so huu han (thieu / rac).
 */
function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function throwIfErrorPayload(data: unknown): void {
  const obj = data as { code?: unknown; message?: unknown } | null;
  if (obj && typeof obj === "object" && typeof obj.code === "number") {
    throw new HttpError(
      obj.code,
      typeof obj.message === "string" ? obj.message : `Twelve Data error ${obj.code}`,
    );
  }
}

/**
 * Twelve Data — adapter MAC DINH cho vang XAUUSD, XAGUSD (doc muc 6, ADR-0002).
 * REST + WebSocket, can API key lay qua ApiKeyStore (Windows Credential Manager
 * o giai doan sau). Key KHONG bao gio xuat hien trong message loi hay log.
 * Full WebSocket chi tu goi Pro; goi Basic free chi stream symbol trial.
 * Luu y: phai goi connect() truoc khi subscribe() — connect() kiem tra va
 * luu key vao bo nho, vi subscribe() la ham dong bo khong the await store.
 */
export class TwelveDataProvider implements IMarketDataProvider {
  readonly id = "twelvedata";
  /**
   * V11-1 (A3): Twelve Data khong tai lieu ro volume cua XAU/USD la
   * loai gi (forex/kim loai khong co khoi luong khop lenh that nhu
   * chung khoan) — gan "unknown", KHONG suy doan thanh tick.
   * Price event WS cung khong co bid/ask (L2) nen spread vang = null.
   */
  readonly volumeKind: VolumeKind = "unknown";
  private readonly subject = createStatusSubject();
  private readonly apiKeyStore: ApiKeyStore | null;
  private readonly configuredSymbols: string[];
  private readonly restBase: string;
  private readonly wsBase: string;
  private readonly fetchImpl: typeof fetch;
  private readonly webSocketFactory: WebSocketFactory;

  private cachedKey: string | null = null;
  /**
   * V11-1b §6.2 (M7): gia tri header `api-credits-used` cua response
   * /time_series gan nhat (null khi response khong mang header).
   * GHI CHU (O-V11-1b-3): TEN HEADER CHUA XAC MINH LIVE (chua co key
   * khi code) — code theo giao thuc R7 §3.3; xac minh live o lan do
   * M7 sau merge, can key live (Founder cap nhu lan L2). Khong log
   * gia tri header vao log thuong (chi dung cho do).
   */
  private lastApiCreditsUsed: number | null = null;
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempt = 0;
  private unsubscribed = false;
  private currentSymbols: string[] = [];
  private currentOnTick: ((t: Tick) => void) | null = null;

  private lastLatencyMsValue = 0;
  private lastTickAtValue = 0;

  constructor(opts: TwelveDataProviderOptions = {}) {
    this.restBase = opts.restBase ?? "https://api.twelvedata.com";
    this.wsBase = opts.wsBase ?? "wss://ws.twelvedata.com/v1/quotes/price";
    if (!this.restBase.startsWith("https://")) {
      throw new Error("[twelvedata] restBase phai bat dau bang https://");
    }
    if (!this.wsBase.startsWith("wss://")) {
      throw new Error("[twelvedata] wsBase phai bat dau bang wss://");
    }
    this.apiKeyStore = opts.apiKeyStore ?? null;
    this.configuredSymbols = opts.symbols ?? [...DEFAULT_SYMBOLS];
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.webSocketFactory = opts.webSocketFactory ?? defaultWebSocketFactory;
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

  /** Lay key tu store; null/rong thi throw loi ro rang, KHONG kem key. */
  private async getKey(): Promise<string> {
    if (this.apiKeyStore === null) throw new Error(MISSING_KEY_MESSAGE);
    const key = await this.apiKeyStore.getKey(this.id);
    if (key === null || key.trim() === "") throw new Error(MISSING_KEY_MESSAGE);
    return key;
  }

  /**
   * Kiem tra key va luu vao bo nho. KHONG emit "connected" o day:
   * trang thai "connected" chi co nghia khi WebSocket mo (onopen emit).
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

  /**
   * Gia tri header `api-credits-used` cua response /time_series gan
   * nhat (M7, V11-1b §6.2): null khi response khong mang header
   * hoac header khong parse duoc — KHONG bia so. Ten header chua
   * xac minh live (O-V11-1b-3).
   */
  lastCreditsUsedHeader(): number | null {
    return this.lastApiCreditsUsed;
  }

  /** Doc header api-credits-used tu response (chi luu so, khong log). */
  private captureCreditsHeader(res: Response): void {
    const raw = res.headers?.get("api-credits-used");
    const value = raw === null ? Number.NaN : Number(raw);
    this.lastApiCreditsUsed = Number.isFinite(value) && value >= 0 ? value : null;
  }

  async history(symbol: string, tf: HistoryTimeframe, from: number, to: number): Promise<Candle[]> {
    const key = await this.getKey();
    const interval = INTERVAL_BY_TF[tf];
    const tfMs = TF_MS[tf];
    // V11-1b §2.3 (sua loi cong thuc cu): outputsize chia theo bucket
    // cua khung, khong chia cung 60.000 cho moi khung. 600 nen HTF
    // < 5000 -> 1 call/khung (1 credit/call, V12-04).
    const needed = Math.max(1, Math.ceil((to - from) / tfMs) + 1);
    const out: Candle[] = [];
    if (needed <= MAX_OUTPUTSIZE_PER_CALL) {
      const url =
        `${this.restBase}/time_series?symbol=${encodeURIComponent(toApiSymbol(symbol))}` +
        `&interval=${interval}&outputsize=${needed}&timezone=UTC&apikey=${encodeURIComponent(key)}`;
      out.push(...(await this.fetchTimeSeries(url)));
    } else {
      // D-26: /time_series toi da 5000/call — 6000 nen M1 = 2 calls
      // (5000 + 1000) = 2 credits. Chia khoang thanh chunk 5000 nen,
      // moi chunk gioi han bang start_date/end_date (khong co ngay
      // thi API luon tra N nen MOI NHAT, khong phai cua so can lay).
      let chunkFrom = from;
      while (chunkFrom <= to) {
        const chunkEnd = Math.min(to + 1, chunkFrom + MAX_OUTPUTSIZE_PER_CALL * tfMs);
        const chunkTo = chunkEnd - 1;
        const outputsize = Math.min(
          MAX_OUTPUTSIZE_PER_CALL,
          Math.max(1, Math.ceil((chunkTo - chunkFrom) / tfMs) + 1),
        );
        const url =
          `${this.restBase}/time_series?symbol=${encodeURIComponent(toApiSymbol(symbol))}` +
          `&interval=${interval}&outputsize=${outputsize}` +
          `&start_date=${encodeURIComponent(toTwelveDataDatetime(chunkFrom))}` +
          `&end_date=${encodeURIComponent(toTwelveDataDatetime(chunkTo))}` +
          `&timezone=UTC&apikey=${encodeURIComponent(key)}`;
        out.push(...(await this.fetchTimeSeries(url)));
        if (chunkEnd > to) break;
        chunkFrom = chunkEnd;
      }
    }
    // API tra GIAM dan -> dao thanh tang dan.
    out.sort((a, b) => a.ts - b.ts);
    return out.filter((c) => c.ts >= from && c.ts <= to);
  }

  /** 1 call /time_series: parse values -> nen (da loc ts hop le). */
  private async fetchTimeSeries(url: string): Promise<Candle[]> {
    const data = await fetchJson(this.fetchImpl, url, undefined, {
      onResponse: (res) => this.captureCreditsHeader(res),
    });
    throwIfErrorPayload(data);
    const values = (data as { values?: unknown })?.values;
    if (!Array.isArray(values)) {
      throw new Error("[twelvedata] Phuong thuc /time_series tra ve khong hop le");
    }
    return values
      .map((row) => {
        const v = row as {
          datetime?: unknown;
          open?: unknown;
          high?: unknown;
          low?: unknown;
          close?: unknown;
          volume?: unknown;
        };
        return {
          ts: parseTwelveDataDatetime(String(v.datetime)),
          o: parseFloat(String(v.open)),
          h: parseFloat(String(v.high)),
          l: parseFloat(String(v.low)),
          c: parseFloat(String(v.close)),
          v: v.volume === undefined || v.volume === null ? 0 : parseFloat(String(v.volume)),
          closed: true,
          // V11-1 (A3): volume Twelve Data chua ro loai -> "unknown".
          volumeKind: "unknown",
        } satisfies Candle;
      })
      .filter((c) => Number.isFinite(c.ts));
  }

  /**
   * Gio server qua /quote (GĐ6, ADR-0025 — sua lech mui gio ~11h).
   *
   * Loi cu: datetime cua /quote la gio dia phuong cua san (khong phai
   * UTC) nhung code cu parse nhu UTC, lech ~11h so voi gio that; trong
   * khi time_series (co timezone=UTC) thi dung gio UTC.
   *
   * Sua: uu tien truong `timestamp` cua /quote (Unix epoch giay, khong
   * phu thuoc mui gio); dong thoi them timezone=UTC vao request de
   * truong `datetime` du phong cung tra ve theo UTC. Khong ton them
   * credit (van 1 call /quote nhu cu).
   */
  async serverTime(): Promise<number> {
    const key = await this.getKey();
    const url =
      `${this.restBase}/quote?symbol=${encodeURIComponent(toApiSymbol(this.configuredSymbols[0] ?? "XAUUSD"))}` +
      `&interval=1min&timezone=UTC&apikey=${encodeURIComponent(key)}`;
    const data = await fetchJson(this.fetchImpl, url);
    throwIfErrorPayload(data);
    const timestamp = (data as { timestamp?: unknown })?.timestamp;
    const tsSeconds =
      typeof timestamp === "number"
        ? timestamp
        : typeof timestamp === "string"
          ? Number(timestamp)
          : Number.NaN;
    if (Number.isFinite(tsSeconds)) {
      return tsSeconds * 1000;
    }
    // Du phong: API cu / thieu timestamp — datetime nay da xin theo UTC.
    const datetime = (data as { datetime?: unknown })?.datetime;
    const ms = typeof datetime === "string" ? parseTwelveDataDatetime(datetime) : Number.NaN;
    if (!Number.isFinite(ms)) {
      throw new Error("[twelvedata] Phuong thuc /quote tra ve khong hop le");
    }
    return ms;
  }

  /**
   * Gia spot moi nhat qua /quote (V11-3, D-33 — poller bac XAGUSD).
   * 1 credit/call. Parse theo tai lieu Twelve Data /quote: `close`
   * (chuoi so) -> tick.last; `timestamp` (Unix giay) -> tick.ts,
   * du phong `datetime` theo UTC nhu serverTime (ADR-0025).
   * `bid`/`ask` chi co khi response mang (so huu han) — /quote cho
   * vang thuong khong co bid/ask (giong WS price event, L2) nen
   * tick co the chi co last; Hub giu bid/ask cu khi tick khong mang.
   * Di qua fetchImpl da throttle cua engine (hang doi credit V11-1b).
   *
   * GHI CHU (O-V11-3-1): TEN TRUONG CHUA XAC MINH LIVE (chua co key
   * khi code) — code theo tai lieu + interface QuoteResponse cua
   * client chinh thuc (close/datetime/timestamp/volume); xac minh
   * live o lan do M7 sau merge (can key live Founder cap nhu lan L2).
   * Neu /quote khong tra `close` cho XAG/USD thi dung truong gia
   * tuong duong ma tai lieu ghi ro — KHONG doan ten truong, KHONG
   * parse mo. Tick khong mang volume (volume /quote la tich luy
   * ngay, khong phai volume phut — poller khong cong vao nen).
   */
  async latestQuote(symbol: string): Promise<Tick> {
    const key = await this.getKey();
    const url =
      `${this.restBase}/quote?symbol=${encodeURIComponent(toApiSymbol(symbol))}` +
      `&interval=1min&timezone=UTC&apikey=${encodeURIComponent(key)}`;
    const data = await fetchJson(this.fetchImpl, url);
    throwIfErrorPayload(data);
    const q = data as {
      close?: unknown;
      bid?: unknown;
      ask?: unknown;
      timestamp?: unknown;
      datetime?: unknown;
    };
    const last = toFiniteNumber(q.close);
    if (last === null) {
      throw new Error("[twelvedata] Phuong thuc /quote tra ve khong hop le (thieu close)");
    }
    const ts = this.quoteTimestamp(q);
    const tick: Tick = { symbol, ts, last };
    const bid = toFiniteNumber(q.bid);
    if (bid !== null) tick.bid = bid;
    const ask = toFiniteNumber(q.ask);
    if (ask !== null) tick.ask = ask;
    return tick;
  }

  /**
   * Moc thoi gian cua 1 response /quote (epoch ms) — cung cach sua
   * mui gio cua serverTime (ADR-0025): uu tien `timestamp` (Unix
   * giay), du phong `datetime` (da xin theo UTC). Throw khi ca 2
   * deu khong dung duoc — khong doan gio.
   */
  private quoteTimestamp(q: { timestamp?: unknown; datetime?: unknown }): number {
    const tsSeconds = toFiniteNumber(q.timestamp);
    if (tsSeconds !== null) return tsSeconds * 1000;
    const datetime = q.datetime;
    const ms = typeof datetime === "string" ? parseTwelveDataDatetime(datetime) : Number.NaN;
    if (!Number.isFinite(ms)) {
      throw new Error("[twelvedata] Phuong thuc /quote tra ve khong hop le (thieu timestamp)");
    }
    return ms;
  }

  subscribe(symbols: string[], onTick: (t: Tick) => void): () => void {
    if (this.cachedKey === null) throw new Error(MISSING_KEY_MESSAGE);
    this.unsubscribeCurrent();
    this.unsubscribed = false;
    this.currentSymbols = [...symbols];
    this.currentOnTick = onTick;
    this.reconnectAttempt = 0;
    this.openSocket();
    return () => this.unsubscribe();
  }

  private openSocket(): void {
    const key = this.cachedKey;
    if (key === null) throw new Error(MISSING_KEY_MESSAGE);
    const url = `${this.wsBase}?apikey=${encodeURIComponent(key)}`;
    const ws = this.webSocketFactory(url);
    this.socket = ws;
    ws.onopen = () => {
      this.reconnectAttempt = 0;
      this.subject.emit("connected");
      ws.send(
        JSON.stringify({
          action: "subscribe",
          params: { symbols: this.currentSymbols.map(toApiSymbol).join(",") },
        }),
      );
      this.startHeartbeat(ws);
    };
    ws.onmessage = (event: MessageEvent) => {
      try {
        const data = JSON.parse(String(event.data)) as {
          event?: unknown;
          symbol?: unknown;
          timestamp?: unknown;
          price?: unknown;
          bid?: unknown;
          ask?: unknown;
        };
        if (data.event !== "price") return;
        const ts = Number(data.timestamp) * 1000;
        if (!Number.isFinite(ts)) return;
        this.lastTickAtValue = ts;
        this.lastLatencyMsValue = Math.max(0, Date.now() - ts);
        const tick: Tick = {
          symbol: fromApiSymbol(String(data.symbol)),
          ts,
          last: Number(data.price),
        };
        if (typeof data.bid === "number") tick.bid = data.bid;
        if (typeof data.ask === "number") tick.ask = data.ask;
        this.currentOnTick?.(tick);
      } catch {
        // JSON loi hoac event khac: bo qua, khong crash.
      }
    };
    ws.onclose = () => this.handleSocketDown();
    ws.onerror = () => this.handleSocketDown();
  }

  private startHeartbeat(ws: WebSocket): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      try {
        ws.send(JSON.stringify({ action: "heartbeat" }));
      } catch {
        // Socket da dong: bo qua, onclose se xu ly reconnect.
      }
    }, HEARTBEAT_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private handleSocketDown(): void {
    this.stopHeartbeat();
    if (this.unsubscribed || this.reconnectTimer !== null) return;
    this.subject.emit("reconnecting");
    const delay = nextBackoffDelayMs(this.reconnectAttempt);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.unsubscribed) return;
      this.openSocket();
    }, delay);
  }

  private unsubscribeCurrent(): void {
    this.unsubscribed = true;
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket !== null) {
      try {
        this.socket.close();
      } catch {
        // Bo qua loi khi dong socket.
      }
      this.socket = null;
    }
  }

  unsubscribe(): void {
    this.unsubscribeCurrent();
    this.currentOnTick = null;
    this.currentSymbols = [];
  }
}
