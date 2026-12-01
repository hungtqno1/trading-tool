import type {
  Candle,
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
const MISSING_KEY_MESSAGE =
  "[twelvedata] Chua cau hinh API key Twelve Data (luu qua Windows Credential Manager / cau hinh app)";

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

  async history(symbol: string, _tf: "1m", from: number, to: number): Promise<Candle[]> {
    const key = await this.getKey();
    const outputsize = Math.min(5000, Math.max(1, Math.ceil((to - from) / 60_000) + 1));
    const url =
      `${this.restBase}/time_series?symbol=${encodeURIComponent(toApiSymbol(symbol))}` +
      `&interval=1min&outputsize=${outputsize}&timezone=UTC&apikey=${encodeURIComponent(key)}`;
    const data = await fetchJson(this.fetchImpl, url);
    throwIfErrorPayload(data);
    const values = (data as { values?: unknown })?.values;
    if (!Array.isArray(values)) {
      throw new Error("[twelvedata] Phuong thuc /time_series tra ve khong hop le");
    }
    const candles = values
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
    // API tra GIAM dan -> dao thanh tang dan.
    candles.sort((a, b) => a.ts - b.ts);
    return candles.filter((c) => c.ts >= from && c.ts <= to);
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
