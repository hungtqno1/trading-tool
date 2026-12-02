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

export interface AllTickProviderOptions {
  /** Lay token tu noi luu tru an toan. Khong truyen thi moi thao tac mang deu bao loi thieu key. */
  apiKeyStore?: ApiKeyStore;
  symbols?: string[];
  /**
   * Ban do ma: symbol cua app -> code AllTick.
   * HOTFIX #3 (30/11/2026, da xac minh live): ma vang mac dinh la `GOLD`
   * (tra ret 200, gia 3666.83); `XAUUSD` tra ret 604 "code unauthorized".
   * Tai khoan nao dung `XAUUSD` thi truyen `{ XAUUSD: "XAUUSD" }`.
   * Ma bac `XAGUSD` CHUA xac minh live — giu nguyen, can kiem tra rieng.
   */
  symbolCodes?: Record<string, string>;
  restBase?: string;
  wsBase?: string;
  fetchImpl?: typeof fetch;
  webSocketFactory?: WebSocketFactory;
}

const DEFAULT_SYMBOLS = ["XAUUSD", "XAGUSD", "BTCUSDT", "ETHUSDT"];
const DEFAULT_CODES: Record<string, string> = {
  XAUUSD: "GOLD",
  XAGUSD: "XAGUSD",
  BTCUSDT: "BTCUSDT",
  ETHUSDT: "ETHUSDT",
};
const HEARTBEAT_MS = 10_000;
const MAX_KLINE_PER_REQUEST = 500;

/**
 * Map khung history -> kline_type cua AllTick (V11-1b §2.2, O-V11-1b-2
 * DA XAC MINH tu tai lieu chinh thuc AllTick — api-reference stock/kline
 * + blog Historical Kline API: 1=1 phut, 5=1 gio, 7=4 gio (co phieu
 * khong ho tro 2h/4h; forex/kim loai qu y/crypto ho tro), 8=ngay.
 * 600 nen HTF = 2 calls (500/call).
 */
const KLINE_TYPE_BY_TF: Record<HistoryTimeframe, number> = {
  "1m": 1,
  "1h": 5,
  "4h": 7,
  "1day": 8,
};
const MAX_HISTORY_PAGES = 20;
const MISSING_KEY_MESSAGE =
  "[alltick] Chua cau hinh API key AllTick (luu qua Windows Credential Manager / cau hinh app)";

/**
 * AllTick — phuong an thay the cho vang XAUUSD, forex, coin (doc muc 6, ADR-0005).
 * REST v1 moi: header `X-API-Key`, latest quote `POST /v1/quote` (JSON body),
 * K-line `GET /v1/kline/{queryData}` (queryData = JSON URL-encoded).
 * WS tick: `wss://quote.alltick.co/quote-b-ws-api?token={token}`, subscribe
 * cmd_id 22004 (gui lai GHI DE toan bo subscription truoc), push tick
 * cmd_id 22998, heartbeat cmd_id 22000 moi 10s.
 *
 * Gioi han goi Free (da xac minh 29/11/2026): chi latest price / close /
 * K-line lich su (1 nam), 10 calls/phut, toi da 1.000 request/ngay, 1 WS;
 * KHONG co real-time tick, order book, latest K-line — tick WS can goi
 * Basic tro len. Gia goi tra phi CHUA XAC MINH chinh thuc — khong hard-code.
 * ToS: cam redistribute du lieu.
 */
export class AllTickProvider implements IMarketDataProvider {
  readonly id = "alltick";
  /**
   * V11-1 (A3): volume AllTick la so luot tick (tick volume), khong
   * phai khoi luong giao dich that — Hub gan nhan "tick" cho nen.
   */
  readonly volumeKind: VolumeKind = "tick";
  private readonly subject = createStatusSubject();
  private readonly apiKeyStore: ApiKeyStore | null;
  private readonly configuredSymbols: string[];
  private readonly symbolCodes: Record<string, string>;
  private readonly codeToSymbol: Record<string, string>;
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
  private seqId = 0;

  private lastLatencyMsValue = 0;
  private lastTickAtValue = 0;

  constructor(opts: AllTickProviderOptions = {}) {
    this.restBase = opts.restBase ?? "https://quote.alltick.co/quote-b-api";
    this.wsBase = opts.wsBase ?? "wss://quote.alltick.co/quote-b-ws-api";
    if (!this.restBase.startsWith("https://")) {
      throw new Error("[alltick] restBase phai bat dau bang https://");
    }
    if (!this.wsBase.startsWith("wss://")) {
      throw new Error("[alltick] wsBase phai bat dau bang wss://");
    }
    this.apiKeyStore = opts.apiKeyStore ?? null;
    this.configuredSymbols = opts.symbols ?? [...DEFAULT_SYMBOLS];
    this.symbolCodes = { ...DEFAULT_CODES, ...(opts.symbolCodes ?? {}) };
    this.codeToSymbol = {};
    for (const [symbol, code] of Object.entries(this.symbolCodes)) {
      this.codeToSymbol[code] = symbol;
    }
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

  private toCode(symbol: string): string {
    return this.symbolCodes[symbol.toUpperCase()] ?? symbol.toUpperCase();
  }

  private fromCode(code: string): string {
    return this.codeToSymbol[code] ?? code;
  }

  private nextSeqId(): number {
    this.seqId += 1;
    return this.seqId;
  }

  private trace(): string {
    return `goldpulse-${Date.now()}-${this.seqId}`;
  }

  /** Lay key tu store; null/rong thi throw loi ro rang, KHONG kem key. */
  private async getKey(): Promise<string> {
    if (this.cachedKey !== null) return this.cachedKey;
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

  private headers(key: string): Record<string, string> {
    return { "X-API-Key": key, "Content-Type": "application/json" };
  }

  /** Tick_time AllTick tra ms; neu gap dang giay thi doi sang ms. */
  private normalizeTs(ts: number): number {
    if (!Number.isFinite(ts)) return Number.NaN;
    return ts < 1e11 ? ts * 1000 : ts;
  }

  private throwIfErrorPayload(data: unknown): void {
    const obj = data as { ret?: unknown; msg?: unknown } | null;
    if (obj && typeof obj === "object" && typeof obj.ret === "number" && obj.ret !== 200) {
      throw new HttpError(
        obj.ret,
        typeof obj.msg === "string" ? obj.msg : `AllTick error ${obj.ret}`,
      );
    }
  }

  private parseTickList(data: unknown): Array<{
    code: string;
    tick_time: number;
    price: number;
    volume: number;
  }> {
    const obj = data as { data?: unknown } | null;
    const inner = (obj?.data ?? {}) as { tick_list?: unknown };
    const list = inner.tick_list;
    if (!Array.isArray(list)) {
      throw new Error("[alltick] Phuong thuc /v1/quote tra ve khong hop le");
    }
    return list.map((row) => {
      const r = row as {
        code?: unknown;
        tick_time?: unknown;
        price?: unknown;
        volume?: unknown;
      };
      return {
        code: String(r.code ?? ""),
        tick_time: this.normalizeTs(Number(r.tick_time)),
        price: Number(r.price),
        volume: r.volume === undefined || r.volume === null ? 0 : Number(r.volume),
      };
    });
  }

  /** Latest quote cho 1..n ma (POST /v1/quote, body JSON). */
  private async latestQuotes(
    symbols: string[],
  ): Promise<Array<{ code: string; tick_time: number; price: number; volume: number }>> {
    const key = await this.getKey();
    const data = await fetchJson(this.fetchImpl, `${this.restBase}/v1/quote`, {
      method: "POST",
      headers: this.headers(key),
      body: JSON.stringify({
        trace: this.trace(),
        data: { symbol_list: symbols.map((s) => ({ code: this.toCode(s) })) },
      }),
    });
    this.throwIfErrorPayload(data);
    return this.parseTickList(data);
  }

  async serverTime(): Promise<number> {
    const quotes = await this.latestQuotes([this.configuredSymbols[0] ?? "XAUUSD"]);
    const first = quotes[0];
    if (!first || !Number.isFinite(first.tick_time)) {
      throw new Error("[alltick] Phuong thuc /v1/quote tra ve khong hop le");
    }
    return first.tick_time;
  }

  async history(symbol: string, tf: HistoryTimeframe, from: number, to: number): Promise<Candle[]> {
    const key = await this.getKey();
    const code = this.toCode(symbol);
    const klineType = KLINE_TYPE_BY_TF[tf];
    const out: Candle[] = [];
    // K-line chi tra nguoc tu kline_timestamp_end (0 = tu nen moi nhat);
    // phan trang nguoc cho toi khi phu het [from, to]. Don vi cua
    // kline_timestamp_end CHUA XAC MINH chinh thuc — gia dinh ms theo tick_time.
    let end = to;
    for (let page = 0; page < MAX_HISTORY_PAGES; page += 1) {
      const queryData = encodeURIComponent(
        JSON.stringify({
          trace: this.trace(),
          data: {
            code,
            kline_type: klineType,
            kline_timestamp_end: end,
            query_kline_num: MAX_KLINE_PER_REQUEST,
            adjust_type: 0,
          },
        }),
      );
      const data = await fetchJson(this.fetchImpl, `${this.restBase}/v1/kline/${queryData}`, {
        headers: { "X-API-Key": key },
      });
      this.throwIfErrorPayload(data);
      const inner = (data as { data?: unknown } | null)?.data as
        { kline_list?: unknown } | undefined;
      const list = inner?.kline_list;
      if (!Array.isArray(list) || list.length === 0) break;
      const candles = list.map((row) => {
        const r = row as {
          timestamp?: unknown;
          open?: unknown;
          close?: unknown;
          high?: unknown;
          low?: unknown;
          volume?: unknown;
        };
        return {
          ts: this.normalizeTs(Number(r.timestamp)),
          o: Number(r.open),
          h: Number(r.high),
          l: Number(r.low),
          c: Number(r.close),
          v: r.volume === undefined || r.volume === null ? 0 : Number(r.volume),
          closed: true,
          // V11-1 (A3): K-line AllTick cho volume = so luot tick.
          volumeKind: "tick",
        } satisfies Candle;
      });
      out.push(...candles);
      const firstTs = Math.min(...candles.map((c) => c.ts));
      if (!Number.isFinite(firstTs) || firstTs <= from) break;
      end = firstTs - 1;
    }
    out.sort((a, b) => a.ts - b.ts);
    return out.filter((c) => Number.isFinite(c.ts) && c.ts >= from && c.ts <= to);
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
    const url = `${this.wsBase}?token=${encodeURIComponent(key)}`;
    const ws = this.webSocketFactory(url);
    this.socket = ws;
    ws.onopen = () => {
      this.reconnectAttempt = 0;
      this.subject.emit("connected");
      // Gui lai TOAN BO danh sach: subscribe moi se GHI DE subscription truoc.
      ws.send(
        JSON.stringify({
          cmd_id: 22004,
          seq_id: this.nextSeqId(),
          trace: this.trace(),
          symbol_list: this.currentSymbols.map((s) => ({ code: this.toCode(s) })),
        }),
      );
      this.startHeartbeat(ws);
    };
    ws.onmessage = (event: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(event.data)) as unknown;
        const msg = parsed as { cmd_id?: unknown; data?: unknown };
        if (msg.cmd_id !== 22998) return; // 22001 heartbeat tra loi, cac cmd khac: bo qua.
        const d = (msg.data ?? {}) as {
          code?: unknown;
          tick_time?: unknown;
          price?: unknown;
          volume?: unknown;
        };
        const ts = this.normalizeTs(Number(d.tick_time));
        if (!Number.isFinite(ts)) return;
        this.lastTickAtValue = ts;
        this.lastLatencyMsValue = Math.max(0, Date.now() - ts);
        const tick: Tick = {
          symbol: this.fromCode(String(d.code ?? "")),
          ts,
          last: Number(d.price),
        };
        if (d.volume !== undefined && d.volume !== null) tick.volume = Number(d.volume);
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
        ws.send(
          JSON.stringify({
            cmd_id: 22000,
            seq_id: this.nextSeqId(),
            trace: this.trace(),
          }),
        );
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
