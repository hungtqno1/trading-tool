import type {
  Candle,
  IMarketDataProvider,
  ObservableLike,
  ProviderStatus,
  Tick,
} from "@goldpulse/core";
import {
  createStatusSubject,
  defaultWebSocketFactory,
  fetchJson,
  nextBackoffDelayMs,
  type WebSocketFactory,
} from "./base.js";

export interface BinanceProviderOptions {
  symbols?: string[];
  restBase?: string;
  wsBase?: string;
  fetchImpl?: typeof fetch;
  webSocketFactory?: WebSocketFactory;
}

const DEFAULT_SYMBOLS = ["BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT"];
const MAX_HISTORY_PAGES = 20;
const KLINES_LIMIT = 1000;

/**
 * Binance Spot — coin BTCUSDT, ETHUSDT... (doc muc 6, providers-verification).
 * Mien phi, khong can key cho du lieu cong khai. REST mirror
 * data-api.binance.vision (CI o My bi 451 voi api.binance.com), WS
 * data-stream.binance.vision. Tick lay tu @trade (realtime); @kline_1m chi
 * cap nhat moi 2s nen KHONG dung lam tick (NFR-01).
 */
export class BinanceProvider implements IMarketDataProvider {
  readonly id = "binance";
  private readonly subject = createStatusSubject();
  private readonly configuredSymbols: string[];
  private readonly restBase: string;
  private readonly wsBase: string;
  private readonly fetchImpl: typeof fetch;
  private readonly webSocketFactory: WebSocketFactory;

  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private unsubscribed = false;
  private currentSymbols: string[] = [];
  private currentOnTick: ((t: Tick) => void) | null = null;

  private lastLatencyMsValue = 0;
  private lastTickAtValue = 0;

  constructor(opts: BinanceProviderOptions = {}) {
    this.restBase = opts.restBase ?? "https://data-api.binance.vision";
    this.wsBase = opts.wsBase ?? "wss://data-stream.binance.vision";
    if (!this.restBase.startsWith("https://")) {
      throw new Error("[binance] restBase phai bat dau bang https://");
    }
    if (!this.wsBase.startsWith("wss://")) {
      throw new Error("[binance] wsBase phai bat dau bang wss://");
    }
    this.configuredSymbols = opts.symbols ?? [...DEFAULT_SYMBOLS];
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.webSocketFactory = opts.webSocketFactory ?? defaultWebSocketFactory;
  }

  get status$(): ObservableLike<ProviderStatus> {
    return this.subject.status$;
  }

  /** Do tre cua tick gan nhat (ms) — Date.now() - E, toi thieu 0. */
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

  /**
   * Kiem tra ket noi bang REST /time. KHONG emit "connected" o day:
   * trang thai "connected" chi co nghia khi WebSocket mo (onopen emit),
   * neu khong den nguon se bao xanh truoc khi co stream that.
   */
  async connect(): Promise<void> {
    try {
      await this.fetchTime();
    } catch (err) {
      this.subject.emit("down");
      throw err;
    }
  }

  private async fetchTime(): Promise<unknown> {
    return fetchJson(this.fetchImpl, `${this.restBase}/api/v3/time`);
  }

  async serverTime(): Promise<number> {
    const data = (await this.fetchTime()) as { serverTime?: unknown };
    if (typeof data?.serverTime !== "number") {
      throw new Error("[binance] Phuong thuc /api/v3/time tra ve khong hop le");
    }
    return data.serverTime;
  }

  async history(symbol: string, _tf: "1m", from: number, to: number): Promise<Candle[]> {
    const sym = symbol.toUpperCase();
    const out: Candle[] = [];
    let startTime = from;
    for (let page = 0; page < MAX_HISTORY_PAGES; page += 1) {
      const url =
        `${this.restBase}/api/v3/klines?symbol=${encodeURIComponent(sym)}` +
        `&interval=1m&limit=${KLINES_LIMIT}&startTime=${startTime}&endTime=${to}`;
      const data = (await fetchJson(this.fetchImpl, url)) as unknown;
      if (!Array.isArray(data) || data.length === 0) break;
      const candles = data.map((row) => {
        const r = row as unknown[];
        return {
          ts: Number(r[0]),
          o: parseFloat(String(r[1])),
          h: parseFloat(String(r[2])),
          l: parseFloat(String(r[3])),
          c: parseFloat(String(r[4])),
          v: parseFloat(String(r[5])),
          closed: true,
        } satisfies Candle;
      });
      out.push(...candles);
      const lastTs = candles[candles.length - 1]?.ts ?? 0;
      if (lastTs >= to) break;
      startTime = lastTs + 1;
    }
    out.sort((a, b) => a.ts - b.ts);
    return out.filter((c) => c.ts >= from && c.ts <= to);
  }

  subscribe(symbols: string[], onTick: (t: Tick) => void): () => void {
    this.unsubscribeCurrent();
    this.unsubscribed = false;
    this.currentSymbols = [...symbols];
    this.currentOnTick = onTick;
    this.reconnectAttempt = 0;
    this.openSocket();
    return () => this.unsubscribe();
  }

  private openSocket(): void {
    const streams = this.currentSymbols.map((s) => `${s.toLowerCase()}@trade`).join("/");
    const url = `${this.wsBase}/stream?streams=${streams}`;
    const ws = this.webSocketFactory(url);
    this.socket = ws;
    ws.onopen = () => {
      this.reconnectAttempt = 0;
      this.subject.emit("connected");
    };
    ws.onmessage = (event: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(event.data)) as unknown;
        const data = (parsed as { data?: unknown })?.data ?? parsed;
        const trade = data as { e?: unknown; s?: unknown; E?: unknown; p?: unknown; q?: unknown };
        if (trade.e !== "trade") return;
        const ts = Number(trade.E);
        if (!Number.isFinite(ts)) return;
        this.lastTickAtValue = ts;
        this.lastLatencyMsValue = Math.max(0, Date.now() - ts);
        this.currentOnTick?.({
          symbol: String(trade.s),
          ts,
          last: parseFloat(String(trade.p)),
          volume: parseFloat(String(trade.q)),
        });
      } catch {
        // JSON loi hoac event khac: bo qua, khong crash.
      }
    };
    ws.onclose = () => this.handleSocketDown();
    ws.onerror = () => this.handleSocketDown();
  }

  private handleSocketDown(): void {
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
