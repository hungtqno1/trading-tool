import type {
  Candle,
  CircuitState,
  HistoryTimeframe,
  IMarketDataProvider,
  ObservableLike,
  ProviderStatus,
  Tick,
  VolumeKind,
  WsCloseInfo,
  WsSubscribeStatus,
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
  /**
   * Nhan ket qua event "subscribe-status" cua WS (thanh cong/that bai
   * + message server) de engine ghi diagnostic — truoc day onmessage
   * nuot moi event khong phai "price" nen subscribe fail im lang.
   * Message da khu key/token + cat ngan truoc khi goi callback.
   */
  onSubscribeStatus?: (status: WsSubscribeStatus) => void;
}

const DEFAULT_SYMBOLS = ["XAUUSD", "XAGUSD"];
const HEARTBEAT_MS = 10_000;
/**
 * Hotfix WS (ADR-0050): 1 ket noi song >= 30.000 ms moi duoc coi la
 * on dinh — backoff + bo dem rot nhanh chi reset sau moc nay
 * (> 3 heartbeat 10s, bang tran backoff 30s).
 */
const STABLE_CONNECTION_MS = 30_000;
/** Hotfix WS (ADR-0050): so lan rot nhanh lien tiep thi mo circuit breaker. */
const FAST_DROP_LIMIT = 5;
/** Hotfix WS (ADR-0050): breaker nghi 60.000 ms truoc khi mo 1 socket tham do. */
const CIRCUIT_OPEN_MS = 60_000;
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

/**
 * "YYYY-MM-DD HH:MM:SS" (UTC) -> epoch ms; "YYYY-MM-DD" (nen ngay
 * 1day) -> 00:00:00 UTC ngay do (slice H1/D1 §10 (a): Twelve Data
 * tra datetime chi ngay cho interval=1day — regex cu bat buoc co
 * gio nen moi nen D1 parse ra NaN -> loc bo het -> D1 0/600 vinh
 * vien). Dang khac -> NaN.
 */
function parseTwelveDataDatetime(datetime: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}):(\d{2}))?/.exec(datetime);
  if (!m) return Number.NaN;
  const [, y, mo, d, h, mi, s] = m as unknown as [
    string,
    string,
    string,
    string,
    string | undefined,
    string | undefined,
    string | undefined,
  ];
  return Date.UTC(
    Number(y),
    Number(mo) - 1,
    Number(d),
    Number(h ?? 0),
    Number(mi ?? 0),
    Number(s ?? 0),
  );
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
  private readonly onSubscribeStatus: ((status: WsSubscribeStatus) => void) | null;
  private lastSubscribeStatusValue: WsSubscribeStatus | null = null;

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
  /** Hotfix WS (ADR-0050): moc mo socket gan nhat (null khi chua mo lan nao). */
  private connectedAtMs: number | null = null;
  /** Hotfix WS (ADR-0050): so lan rot nhanh (< 30s) lien tiep. */
  private fastDropCount = 0;
  /** Hotfix WS (ADR-0050): timer mo socket tham do sau khi breaker nghi du 60s. */
  private breakerTimer: ReturnType<typeof setTimeout> | null = null;
  /** Hotfix WS (ADR-0050): moc mo breaker (null khi breaker dong). */
  private breakerOpenedAtMs: number | null = null;
  /** Hotfix WS (ADR-0050): timer dong breaker khi tham do song > 30s. */
  private stableTimer: ReturnType<typeof setTimeout> | null = null;
  /** Hotfix WS (ADR-0050): thong tin dong socket gan nhat. */
  private lastCloseValue: WsCloseInfo | null = null;
  /**
   * Hotfix watchdog im lang WS (§10): reason cho xu ly khi Hub ep
   * dong socket (forceClose luu, handleSocketDown dung lam reason +
   * danh dau silence). Chi xoa khi mo socket moi (openSocket).
   */
  private pendingCloseReason: string | null = null;
  /**
   * Hotfix watchdog im lang WS (§10, Bo sung 2): true khi socket
   * hien tai da nhan >= 1 price event — tham do chi "dau" khi co
   * du lieu, khong chi song du 30s. Reset false moi lan mo socket.
   */
  private receivedPriceThisConnection = false;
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
    this.onSubscribeStatus = opts.onSubscribeStatus ?? null;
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

  /** Thong tin dong socket gan nhat (hotfix WS, ADR-0050) — null khi chua dong lan nao. */
  get lastClose(): WsCloseInfo | null {
    return this.lastCloseValue;
  }

  /** Ket qua subscribe WS gan nhat (event "subscribe-status") — null khi chua nhan. */
  get lastSubscribeStatus(): WsSubscribeStatus | null {
    return this.lastSubscribeStatusValue;
  }

  /**
   * Xu ly event khong phai "price": chi "subscribe-status" moi co y
   * nghia chan doan (dang ky symbol thanh cong/that bai + message).
   * Luu vao lastSubscribeStatus + goi callback diagnostic. Message
   * server duoc khu key hien tai + tham so apikey/token trong URL
   * va cat 300 ky tu — khong bao gio log key.
   */
  private handleSubscribeStatus(data: Record<string, unknown>): void {
    const symbolsOf = (v: unknown): string[] =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    let message = typeof data.message === "string" ? data.message : null;
    if (message !== null) {
      if (this.cachedKey !== null && this.cachedKey !== "") {
        message = message.split(this.cachedKey).join("[redacted]");
      }
      message = message
        .replace(/([?&](?:apikey|api_key|token)=)[^&\s"']+/gi, "$1[redacted]")
        .slice(0, 300);
    }
    const status: WsSubscribeStatus = {
      status: typeof data.status === "string" ? data.status : "unknown",
      success: symbolsOf(data.success),
      fails: symbolsOf(data.fails),
      message,
      atMs: Date.now(),
    };
    this.lastSubscribeStatusValue = status;
    try {
      this.onSubscribeStatus?.(status);
    } catch {
      // Callback diagnostic loi khong duoc lam hong luong tick.
    }
  }

  /** Trang thai circuit breaker (hotfix WS, ADR-0050). */
  circuitState(): CircuitState {
    return {
      open: this.breakerOpenedAtMs !== null,
      openedAtMs: this.breakerOpenedAtMs,
      cooldownMs: CIRCUIT_OPEN_MS,
    };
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
    // Subscribe moi co chu y: reset ca backoff lan bo dem rot nhanh
    // (unsubscribeCurrent da dong breaker + xoa connectedAtMs).
    this.reconnectAttempt = 0;
    this.fastDropCount = 0;
    this.openSocket();
    return () => this.unsubscribe();
  }

  private openSocket(): void {
    const key = this.cachedKey;
    if (key === null) throw new Error(MISSING_KEY_MESSAGE);
    // Hotfix watchdog im lang WS (§10): socket moi = lan rot moi —
    // xoa reason cho xu ly + reset co nhan price cua ket noi nay.
    this.pendingCloseReason = null;
    this.receivedPriceThisConnection = false;
    const url = `${this.wsBase}?apikey=${encodeURIComponent(key)}`;
    const ws = this.webSocketFactory(url);
    this.socket = ws;
    ws.onopen = () => {
      // Hotfix WS (ADR-0050): onopen CHI ghi moc mo — KHONG reset
      // reconnectAttempt o day (reset chi khi ket noi on dinh > 30s,
      // xem handleSocketDown). Reset o onopen la goc re cua vong
      // mo-roi-rot dot credit: backoff khong bao gio tang qua 1s.
      this.connectedAtMs = Date.now();
      this.subject.emit("connected");
      ws.send(
        JSON.stringify({
          action: "subscribe",
          params: { symbols: this.currentSymbols.map(toApiSymbol).join(",") },
        }),
      );
      this.startHeartbeat(ws);
      this.scheduleStableTimer();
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
        if (data.event !== "price") {
          // Khong nuot event subscribe-status: subscribe fail (sai
          // goi/symbol khong co quyen) truoc day im lang tuyet doi.
          if (data.event === "subscribe-status") {
            this.handleSubscribeStatus(data as Record<string, unknown>);
          }
          return;
        }
        const ts = Number(data.timestamp) * 1000;
        if (!Number.isFinite(ts)) return;
        // Hotfix watchdog im lang WS (§10, Bo sung 2): socket nay da
        // dua du lieu — tham do chi "dau" khi co >= 1 price event.
        this.receivedPriceThisConnection = true;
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
    ws.onclose = (e: CloseEvent) => {
      // Hotfix WS (ADR-0050): bat ma/reason tu CloseEvent (truoc day
      // bo hoan toan). FakeSocket trong test truyen {} nen phai chiu
      // duoc code/reason thieu (ve null / "").
      this.handleSocketDown({
        code: typeof e.code === "number" ? e.code : null,
        reason: typeof e.reason === "string" ? e.reason : "",
      });
    };
    // Error event khong mang code — ghi nhan la "error" (code null).
    ws.onerror = () => this.handleSocketDown({ code: null, reason: "error" });
  }

  /**
   * Hotfix watchdog im lang WS (§10): Hub ep dong socket khi phat
   * hien im lang > 30s luc thi truong mo + status connected. Chi
   * luu reason cho xu ly roi dong thuong (ma 1000, app chu dong
   * dong) — onclose/onerror chay handleSocketDown nhu rot that
   * (backoff / breaker / diagnostic). KHONG goi handleSocketDown
   * truc tiep. Dong that bai thi bo qua, watchdog thu lai lan sau.
   */
  forceClose(reason: string): void {
    if (this.unsubscribed) return;
    const ws = this.socket;
    if (ws === null) return;
    this.pendingCloseReason = reason;
    try {
      ws.close();
    } catch {
      // Dong that bai: bo qua, watchdog thu lai o lan kiem tra sau.
    }
  }

  /**
   * O-E6 (follow-up PR #43): dong socket hien tai ma KHONG chay
   * handleSocketDown — dung khi socket da bi ket luan vo dung
   * (tham do im lang). Go handler truoc khi dong: socket mo coi
   * khong duoc gui tick / kich reconnect nua; ke toan do caller lam.
   */
  private closeSocketQuietly(): void {
    const ws = this.socket;
    this.socket = null;
    if (ws === null) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onclose = null;
    ws.onerror = null;
    try {
      ws.close();
    } catch {
      // Bo qua loi khi dong socket.
    }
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

  /**
   * Hotfix WS (ADR-0050): xu ly socket rot — backoff tang that (chi
   * reset sau > 30s on dinh), dem rot nhanh, mo circuit breaker sau
   * 5 lan rot nhanh lien tiep.
   *
   * Thu tu ghi lastClose: onerror thuong chay TRUOC onclose (mang
   * that) nen ca 2 lan deu ghi — dong sau (co ma that) ghi de dong
   * truoc (chi "error"). Guard reconnectTimer chan dem trung khi ca
   * 2 event cung chay cho 1 lan rot. Dong co chu y (unsubscribe)
   * khong ghi — unsubscribed da true truoc khi socket dong.
   * Hotfix watchdog im lang WS (§10): reason cho xu ly (do
   * forceClose luu) KHONG xoa o day (onerror thuong chay truoc
   * onclose — ca 2 lan ghi deu phai mang silence=true); reason chi
   * xoa khi mo socket moi (openSocket). Lan dong do watchdog cưỡng
   * bức PHẢI tính là rớt nhanh (Bổ sung 1 §10.2) — bỏ qua nhánh
   * reset ổn định bất kể lifetime.
   */
  private handleSocketDown(close?: { code: number | null; reason: string }): void {
    this.stopHeartbeat();
    this.clearStableTimer();
    if (this.unsubscribed) return;
    const closeInfo: WsCloseInfo = {
      code: close?.code ?? null,
      // Hotfix watchdog im lang WS (§10): lan dong do watchdog ep
      // dong thi dung reason cho xu ly ("ws-silence") thay vi reason
      // rong cua CloseEvent; lan rot thuong giu reason goc.
      reason: this.pendingCloseReason ?? close?.reason ?? "",
      atMs: Date.now(),
      attempt: this.reconnectAttempt,
    };
    if (this.pendingCloseReason !== null) closeInfo.silence = true;
    this.lastCloseValue = closeInfo;
    // 1 dong moi lan dong (devtools; khong chua key — code/reason
    // khong mang credential; reason cat 200 ky tu de log khong dai).
    console.warn(
      `[twelvedata] Socket dong: code=${this.lastCloseValue.code ?? "null"} ` +
        `reason="${this.lastCloseValue.reason.slice(0, 200)}" attempt=${this.reconnectAttempt}` +
        (this.lastCloseValue.silence === true ? " silence" : ""),
    );
    if (this.reconnectTimer !== null) return;
    // Dang nghi breaker (chua mo tham do): dong nay chi co the la
    // onclose muon cua socket cu — khong dem, khong hen lai.
    if (this.breakerOpenedAtMs !== null && this.breakerTimer !== null) return;
    // Hotfix watchdog im lang WS (§10, Bo sung 1): lan dong do
    // watchdog cưỡng bức PHẢI tính là rớt nhanh — bỏ qua nhánh reset
    // ổn định bất kể lifetime (neu khong, endpoint im lặng dai dẳng
    // khong bao giờ mở breaker vi lifetime dài -> stable -> reset).
    const watchdogForced = this.pendingCloseReason !== null;
    const stable =
      !watchdogForced &&
      this.connectedAtMs !== null &&
      Date.now() - this.connectedAtMs >= STABLE_CONNECTION_MS;
    if (stable) {
      // Ket noi song > 30s chung minh endpoint dung duoc — lan rot
      // nay la su co moi, reset ca backoff lan bo dem rot nhanh.
      this.reconnectAttempt = 0;
      this.fastDropCount = 0;
    } else {
      this.fastDropCount += 1;
    }
    if (this.fastDropCount >= FAST_DROP_LIMIT) {
      this.openBreaker();
      return;
    }
    this.subject.emit("reconnecting");
    const delay = nextBackoffDelayMs(this.reconnectAttempt);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.unsubscribed) return;
      this.openSocket();
    }, delay);
  }

  /**
   * Hotfix WS (ADR-0050): mo circuit breaker — huy timer reconnect
   * dang cho, emit "circuit-open", hen 1 socket tham do sau 60s.
   * fastDropCount KHONG reset o day: tham do rot nhanh phai mo lai
   * breaker ngay (xem handleSocketDown), khong phai thu them 5 lan.
   */
  private openBreaker(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.breakerTimer !== null) return; // breaker da mo, dang nghi
    this.breakerOpenedAtMs = Date.now();
    this.subject.emit("circuit-open");
    this.breakerTimer = setTimeout(() => {
      this.breakerTimer = null;
      if (this.unsubscribed) return;
      // Half-open: mo 1 socket tham do duy nhat.
      this.openSocket();
    }, CIRCUIT_OPEN_MS);
  }

  /** Hotfix WS (ADR-0050): dong breaker ngay (subscribe moi / unsubscribe). */
  private closeBreaker(): void {
    if (this.breakerTimer !== null) {
      clearTimeout(this.breakerTimer);
      this.breakerTimer = null;
    }
    this.breakerOpenedAtMs = null;
  }

  /**
   * Hotfix WS (ADR-0050): khi socket mo trong luc breaker dang mo
   * (tham do), hen 30s — tham do song du 30s thi breaker dong
   * (fastDropCount = 0, reconnectAttempt = 0). Chi hen khi breaker
   * dang mo; ket noi thuong khong can timer nay (reset xay ra o
   * handleSocketDown khi rot sau on dinh).
   *
   * Hotfix watchdog im lang WS (§10, Bo sung 2): "on dinh" cua tham
   * do = song > 30s VA da nhan >= 1 price event. Tham do im lang
   * (0 price) tinh la rot nhanh — mo lai breaker 60s thay vi dong.
   * Callback chi chay khi socket van mo + breaker van mo
   * (handleSocketDown da clear timer khi socket dong, nen lan dong
   * — ke ca qua watchdog + Bo sung 1 — da duoc xu ly o do).
   */
  private scheduleStableTimer(): void {
    this.clearStableTimer();
    if (this.breakerOpenedAtMs === null) return;
    this.stableTimer = setTimeout(() => {
      this.stableTimer = null;
      if (this.socket === null || this.breakerOpenedAtMs === null) return;
      if (!this.receivedPriceThisConnection) {
        // Tham do im lang: khong dua du lieu thi khong dung duoc —
        // tinh la rot nhanh, mo lai breaker 60s.
        // O-E6 (follow-up PR #43): dong socket tham do mo coi +
        // dung heartbeat cua no — socket chet khong duoc gui tick
        // hay kich reconnect nua (ke toan lam o day + openBreaker).
        this.closeSocketQuietly();
        this.stopHeartbeat();
        this.fastDropCount += 1;
        this.openBreaker();
        return;
      }
      this.breakerOpenedAtMs = null;
      this.fastDropCount = 0;
      this.reconnectAttempt = 0;
    }, STABLE_CONNECTION_MS);
  }

  private clearStableTimer(): void {
    if (this.stableTimer !== null) {
      clearTimeout(this.stableTimer);
      this.stableTimer = null;
    }
  }

  private unsubscribeCurrent(): void {
    this.unsubscribed = true;
    this.stopHeartbeat();
    this.clearStableTimer();
    this.closeBreaker();
    this.connectedAtMs = null;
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
