import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BinanceProvider } from "./binance.js";

type Handler = ((event: unknown) => void) | null;

/** WebSocket gia toi thieu cho test — khong mang that. */
class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  readonly url: string;
  onopen: Handler = null;
  onmessage: Handler = null;
  onclose: Handler = null;
  onerror: Handler = null;
  sent: string[] = [];
  closed = false;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.onclose?.({});
  }

  open(): void {
    this.onopen?.({});
  }

  receive(data: unknown): void {
    this.onmessage?.({ data: typeof data === "string" ? data : JSON.stringify(data) });
  }

  triggerClose(): void {
    this.closed = true;
    this.onclose?.({});
  }
}

function jsonResponse(status: number, body: unknown, retryAfter?: string): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name === "Retry-After" ? (retryAfter ?? null) : null) },
    json: async () => body,
  } as unknown as Response;
}

function klinesResponse(rows: Array<[number, string, string, string, string, string]>): Response {
  return jsonResponse(200, rows);
}

const T0 = 1_700_000_000_000; // moc mo nen M1

describe("BinanceProvider", () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("symbols() chua BTCUSDT", async () => {
    const p = new BinanceProvider({ fetchImpl: async () => jsonResponse(200, {}) });
    expect(await p.symbols()).toContain("BTCUSDT");
  });

  it("constructor throw khi base khong phai https/wss", () => {
    expect(() => new BinanceProvider({ restBase: "http://x.test" })).toThrow();
    expect(() => new BinanceProvider({ wsBase: "ws://x.test" })).toThrow();
  });

  it("connect thanh cong khong emit connected (chi WS onopen moi emit); serverTime tra so ms", async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toBe("https://data-api.binance.vision/api/v3/time");
      return jsonResponse(200, { serverTime: T0 });
    });
    const p = new BinanceProvider({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    await p.connect();
    expect(states).not.toContain("connected");
    expect(await p.serverTime()).toBe(T0);
  });

  it("connect that bai -> down + throw loi goc", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(500, {}));
    const p = new BinanceProvider({
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    await expect(p.connect()).rejects.toMatchObject({ name: "HttpError", status: 500 });
    expect(states).toContain("down");
  });

  it("history phan trang 2 lan goi + map dung OHLCV, sap xep tang dan, loc [from, to]", async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      urls.push(url);
      if (urls.length === 1) {
        return klinesResponse([
          [T0, "100", "110", "90", "105", "1.5"],
          [T0 + 60_000, "105", "115", "95", "110", "2.5"],
        ]);
      }
      return klinesResponse([[T0 + 120_000, "110", "120", "100", "115", "3.5"]]);
    });
    const p = new BinanceProvider({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const candles = await p.history("btcusdt", "1m", T0, T0 + 120_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(urls[0]).toContain("symbol=BTCUSDT");
    expect(urls[0]).toContain("interval=1m");
    expect(urls[0]).toContain("limit=1000");
    expect(urls[1]).toContain(`startTime=${T0 + 60_000 + 1}`); // nen cuoi trang 1 + 1
    expect(candles).toEqual([
      { ts: T0, o: 100, h: 110, l: 90, c: 105, v: 1.5, closed: true, volumeKind: "exchange" },
      {
        ts: T0 + 60_000,
        o: 105,
        h: 115,
        l: 95,
        c: 110,
        v: 2.5,
        closed: true,
        volumeKind: "exchange",
      },
      {
        ts: T0 + 120_000,
        o: 110,
        h: 120,
        l: 100,
        c: 115,
        v: 3.5,
        closed: true,
        volumeKind: "exchange",
      },
    ]);
  });

  it("history gap 429 roi 200 thi retry thanh cong", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(429, {}, "0"))
      .mockResolvedValueOnce(klinesResponse([[T0, "100", "110", "90", "105", "1.5"]]));
    const p = new BinanceProvider({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const candles = await p.history("BTCUSDT", "1m", T0, T0);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(candles).toHaveLength(1);
    expect(candles[0]?.c).toBe(105);
  });

  it("subscribe parse trade event dang combined {stream, data} va dang truc tiep", () => {
    const p = new BinanceProvider({
      fetchImpl: async () => jsonResponse(200, {}),
      webSocketFactory: ((url: string) => new FakeWebSocket(url)) as unknown as (
        url: string,
      ) => WebSocket,
    });
    const ticks: Array<{ symbol: string; ts: number; last: number; volume?: number }> = [];
    const off = p.subscribe(["BTCUSDT", "ETHUSDT"], (t) => ticks.push(t));
    expect(FakeWebSocket.instances).toHaveLength(1);
    const ws = FakeWebSocket.instances[0]!;
    expect(ws.url).toBe(
      "wss://data-stream.binance.vision/stream?streams=btcusdt@trade/btcusdt@bookTicker/ethusdt@trade/ethusdt@bookTicker",
    );
    ws.open();
    const now = Date.now();
    ws.receive({
      stream: "btcusdt@trade",
      data: { e: "trade", E: now - 50, s: "BTCUSDT", p: "67000.5", q: "0.01" },
    });
    ws.receive({ e: "trade", E: now - 20, s: "ETHUSDT", p: "3500.25", q: "0.5" });
    // Event khac + JSON loi: bo qua, khong crash.
    ws.receive({ e: "kline", E: now, s: "BTCUSDT" });
    ws.receive("{khong phai json");
    expect(ticks).toEqual([
      { symbol: "BTCUSDT", ts: now - 50, last: 67000.5, volume: 0.01 },
      { symbol: "ETHUSDT", ts: now - 20, last: 3500.25, volume: 0.5 },
    ]);
    expect(p.lastTickAt).toBe(now - 20);
    expect(p.lastLatencyMs).toBeGreaterThanOrEqual(0);
    expect(p.lastLatencyMs).toBeLessThan(10_000);
    off();
    expect(ws.closed).toBe(true);
  });

  it("bookTicker (V11-1): chi cap nhat bid/ask luu tru, khong phat tick; trade ke tiep kem bid/ask", () => {
    const p = new BinanceProvider({
      fetchImpl: async () => jsonResponse(200, {}),
      webSocketFactory: ((url: string) => new FakeWebSocket(url)) as unknown as (
        url: string,
      ) => WebSocket,
    });
    const ticks: Array<{ symbol: string; ts: number; last: number; bid?: number; ask?: number }> =
      [];
    // V11-1 (A3): volume Binance la khoi luong khop lenh that.
    expect(p.volumeKind).toBe("exchange");
    const off = p.subscribe(["BTCUSDT"], (t) => ticks.push(t));
    const ws = FakeWebSocket.instances[0]!;
    ws.open();
    const now = Date.now();
    // bookTicker truoc trade: khong phat tick, chi luu bid/ask.
    ws.receive({
      stream: "btcusdt@bookTicker",
      data: { e: "bookTicker", E: now - 40, s: "BTCUSDT", b: "66999.5", a: "67000.5" },
    });
    expect(ticks).toHaveLength(0);
    ws.receive({
      stream: "btcusdt@trade",
      data: { e: "trade", E: now - 30, s: "BTCUSDT", p: "67000.0", q: "0.01" },
    });
    expect(ticks).toEqual([
      { symbol: "BTCUSDT", ts: now - 30, last: 67000, volume: 0.01, bid: 66999.5, ask: 67000.5 },
    ]);
    // bookTicker sai so -> bo qua, giu bid/ask cu.
    ws.receive({
      stream: "btcusdt@bookTicker",
      data: { e: "bookTicker", E: now - 20, s: "BTCUSDT", b: "khong-phai-so", a: "67000.5" },
    });
    ws.receive({
      stream: "btcusdt@trade",
      data: { e: "trade", E: now - 10, s: "BTCUSDT", p: "67001.0", q: "0.02" },
    });
    expect(ticks[1]).toEqual({
      symbol: "BTCUSDT",
      ts: now - 10,
      last: 67001,
      volume: 0.02,
      bid: 66999.5,
      ask: 67000.5,
    });
    off();
  });

  it("reconnect: close -> reconnecting -> sau backoff mo socket moi + subscribe lai", () => {
    vi.useFakeTimers();
    const p = new BinanceProvider({
      fetchImpl: async () => jsonResponse(200, {}),
      webSocketFactory: ((url: string) => new FakeWebSocket(url)) as unknown as (
        url: string,
      ) => WebSocket,
    });
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    const off = p.subscribe(["BTCUSDT"], () => undefined);
    const ws1 = FakeWebSocket.instances[0]!;
    ws1.open();
    expect(states).toContain("connected");
    ws1.triggerClose();
    expect(states).toContain("reconnecting");
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1000); // backoff attempt 0
    expect(FakeWebSocket.instances).toHaveLength(2);
    const ws2 = FakeWebSocket.instances[1]!;
    expect(ws2.url).toBe(ws1.url);
    ws2.open();
    // Attempt reset ve 0 khi open thanh cong: close tiep theo cung backoff 1000ms.
    ws2.triggerClose();
    vi.advanceTimersByTime(999);
    expect(FakeWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(3);
    off();
  });

  it("unsubscribe khi dang cho reconnect thi huy timer, khong mo socket moi", () => {
    vi.useFakeTimers();
    const p = new BinanceProvider({
      fetchImpl: async () => jsonResponse(200, {}),
      webSocketFactory: ((url: string) => new FakeWebSocket(url)) as unknown as (
        url: string,
      ) => WebSocket,
    });
    const off = p.subscribe(["BTCUSDT"], () => undefined);
    const ws1 = FakeWebSocket.instances[0]!;
    ws1.open();
    ws1.triggerClose();
    off();
    vi.advanceTimersByTime(30_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});

describe("BinanceProvider — history HTF (V11-1b §2)", () => {
  it("map interval: 1h->1h, 4h->4h, 1day->1d; nen tra dung OHLCV + volumeKind exchange", async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      urls.push(url);
      return klinesResponse([
        [T0, "100", "110", "90", "105", "12"],
        [T0 + 3_600_000, "105", "115", "95", "110", "13"],
      ]);
    });
    const p = new BinanceProvider({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const h1 = await p.history("BTCUSDT", "1h", T0, T0 + 3_600_000);
    expect(urls[0]).toContain("interval=1h");
    expect(h1).toEqual([
      { ts: T0, o: 100, h: 110, l: 90, c: 105, v: 12, closed: true, volumeKind: "exchange" },
      {
        ts: T0 + 3_600_000,
        o: 105,
        h: 115,
        l: 95,
        c: 110,
        v: 13,
        closed: true,
        volumeKind: "exchange",
      },
    ]);
    urls.length = 0;
    await p.history("BTCUSDT", "4h", T0, T0 + 14_400_000);
    expect(urls[0]).toContain("interval=4h");
    urls.length = 0;
    await p.history("BTCUSDT", "1day", T0, T0 + 86_400_000);
    expect(urls[0]).toContain("interval=1d");
  });
});
