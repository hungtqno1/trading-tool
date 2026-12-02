import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AllTickProvider } from "./alltick.js";
import type { ApiKeyStore } from "./base.js";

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

const TEST_KEY = "test-alltick-token";
const keyStore: ApiKeyStore = { getKey: async () => TEST_KEY };
const emptyStore: ApiKeyStore = { getKey: async () => null };

function makeProvider(
  opts: {
    store?: ApiKeyStore;
    fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
    symbolCodes?: Record<string, string>;
  } = {},
): AllTickProvider {
  return new AllTickProvider({
    apiKeyStore: opts.store ?? keyStore,
    fetchImpl: (opts.fetchImpl ?? (async () => jsonResponse(200, {}))) as unknown as typeof fetch,
    webSocketFactory: ((url: string) => new FakeWebSocket(url)) as unknown as (
      url: string,
    ) => WebSocket,
    symbolCodes: opts.symbolCodes,
  });
}

const T0 = 1_700_000_000_000; // moc mo nen M1

describe("AllTickProvider", () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("symbols() mac dinh chua XAUUSD, BTCUSDT", async () => {
    const p = makeProvider();
    expect(await p.symbols()).toEqual(["XAUUSD", "XAGUSD", "BTCUSDT", "ETHUSDT"]);
  });

  it("constructor throw khi base khong phai https/wss", () => {
    expect(
      () => new AllTickProvider({ apiKeyStore: keyStore, restBase: "http://x.test" }),
    ).toThrow();
    expect(() => new AllTickProvider({ apiKeyStore: keyStore, wsBase: "ws://x.test" })).toThrow();
  });

  it("thieu key -> connect/history/serverTime/subscribe throw loi ro rang", async () => {
    const p = makeProvider({ store: emptyStore });
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    await expect(p.connect()).rejects.toThrow("Chua cau hinh API key AllTick");
    await expect(p.history("XAUUSD", "1m", T0, T0 + 60_000)).rejects.toThrow(
      "Chua cau hinh API key AllTick",
    );
    await expect(p.serverTime()).rejects.toThrow("Chua cau hinh API key AllTick");
    expect(() => p.subscribe(["XAUUSD"], () => undefined)).toThrow("Chua cau hinh API key AllTick");
    expect(states).toContain("down");
  });

  it("connect co key thanh cong, khong emit connected truoc khi WS mo", async () => {
    const p = makeProvider();
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    await p.connect();
    expect(states).not.toContain("connected");
  });

  it("serverTime qua POST /v1/quote: header X-API-Key, body symbol_list, tra tick_time", async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      return jsonResponse(200, {
        ret: 200,
        msg: "ok",
        data: {
          tick_list: [{ code: "GOLD", seq: "1", tick_time: T0, price: "2650.5", volume: "10" }],
        },
      });
    };
    const p = makeProvider({ fetchImpl });
    await expect(p.serverTime()).resolves.toBe(T0);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe("https://quote.alltick.co/quote-b-api/v1/quote");
    expect(seen[0]?.init?.method).toBe("POST");
    expect((seen[0]?.init?.headers as Record<string, string>)["X-API-Key"]).toBe(TEST_KEY);
    const body = JSON.parse(String(seen[0]?.init?.body ?? "{}")) as {
      data?: { symbol_list?: Array<{ code?: string }> };
    };
    // HOTFIX #3: ma vang mac dinh la GOLD (da xac minh live 30/11/2026:
    // GOLD tra ret 200; XAUUSD tra ret 604 "code unauthorized").
    expect(body.data?.symbol_list).toEqual([{ code: "GOLD" }]);
  });

  it("serverTime: payload ret 604 -> HttpError 604 'code unauthorized' (HOTFIX #3)", async () => {
    const fetchImpl = async () => jsonResponse(200, { ret: 604, msg: "code unauthorized" });
    const p = makeProvider({ fetchImpl });
    await expect(p.serverTime()).rejects.toMatchObject({
      name: "HttpError",
      status: 604,
      message: "code unauthorized",
    });
  });

  it("serverTime: payload ret != 200 -> HttpError, khong lo key", async () => {
    const fetchImpl = async () => jsonResponse(200, { ret: 401, msg: "invalid token" });
    const p = makeProvider({ fetchImpl });
    await expect(p.serverTime()).rejects.toMatchObject({
      name: "HttpError",
      status: 401,
      message: "invalid token",
    });
  });

  it("history: GET /v1/kline/{queryData} phan trang nguoc, map dung OHLC, loc [from, to]", async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      urls.push(url);
      if (urls.length === 1) {
        return jsonResponse(200, {
          ret: 200,
          msg: "ok",
          data: {
            kline_list: [
              {
                timestamp: T0 + 60_000,
                open: "105",
                close: "110",
                high: "115",
                low: "95",
                volume: "2",
              },
              {
                timestamp: T0 + 120_000,
                open: "110",
                close: "115",
                high: "120",
                low: "100",
                volume: "3",
              },
            ],
          },
        });
      }
      return jsonResponse(200, {
        ret: 200,
        msg: "ok",
        data: {
          kline_list: [
            { timestamp: T0, open: "100", close: "105", high: "110", low: "90", volume: "1" },
          ],
        },
      });
    });
    const p = makeProvider({ fetchImpl });
    const candles = await p.history("XAUUSD", "1m", T0, T0 + 120_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(urls[0]).toContain("/v1/kline/");
    const q1 = JSON.parse(decodeURIComponent(urls[0]!.split("/v1/kline/")[1] ?? "{}")) as {
      data?: {
        code?: string;
        kline_type?: number;
        kline_timestamp_end?: number;
        query_kline_num?: number;
      };
    };
    expect(q1.data).toEqual({
      code: "GOLD", // HOTFIX #3: ma vang mac dinh la GOLD, khong phai XAUUSD
      kline_type: 1,
      kline_timestamp_end: T0 + 120_000,
      query_kline_num: 500,
      adjust_type: 0,
    });
    const q2 = JSON.parse(decodeURIComponent(urls[1]!.split("/v1/kline/")[1] ?? "{}")) as {
      data?: { kline_timestamp_end?: number };
    };
    expect(q2.data?.kline_timestamp_end).toBe(T0 + 60_000 - 1); // nen dau trang 1 - 1
    expect(candles).toEqual([
      { ts: T0, o: 100, h: 110, l: 90, c: 105, v: 1, closed: true, volumeKind: "tick" },
      { ts: T0 + 60_000, o: 105, h: 115, l: 95, c: 110, v: 2, closed: true, volumeKind: "tick" },
      { ts: T0 + 120_000, o: 110, h: 120, l: 100, c: 115, v: 3, closed: true, volumeKind: "tick" },
    ]);
  });

  it("history dung ban do ma cau hinh duoc (ghi de GOLD mac dinh -> XAUUSD)", async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return jsonResponse(200, { ret: 200, data: { kline_list: [] } });
    };
    // HOTFIX #3: mac dinh da la GOLD; tai khoan nao dung XAUUSD thi ghi de
    // { XAUUSD: "XAUUSD" } — co che override van hoat dong.
    const p = makeProvider({ fetchImpl, symbolCodes: { XAUUSD: "XAUUSD" } });
    await p.history("XAUUSD", "1m", T0, T0);
    const q = JSON.parse(decodeURIComponent(urls[0]!.split("/v1/kline/")[1] ?? "{}")) as {
      data?: { code?: string };
    };
    expect(q.data?.code).toBe("XAUUSD");
  });

  it("subscribe: WS gui cmd 22004 voi toan bo danh sach, parse tick cmd 22998, bo qua cmd khac", async () => {
    const p = makeProvider();
    await p.connect();
    const ticks: Array<{ symbol: string; ts: number; last: number; volume?: number }> = [];
    const off = p.subscribe(["XAUUSD", "BTCUSDT"], (t) => ticks.push(t));
    expect(FakeWebSocket.instances).toHaveLength(1);
    const ws = FakeWebSocket.instances[0]!;
    expect(ws.url).toBe(`wss://quote.alltick.co/quote-b-ws-api?token=${TEST_KEY}`);
    ws.open();
    const sub = JSON.parse(ws.sent[0] ?? "{}") as {
      cmd_id?: number;
      symbol_list?: Array<{ code?: string }>;
    };
    expect(sub.cmd_id).toBe(22004);
    expect(sub.symbol_list).toEqual([{ code: "GOLD" }, { code: "BTCUSDT" }]);
    const now = Date.now();
    ws.receive({
      cmd_id: 22998,
      data: { code: "GOLD", seq: "7", tick_time: now - 50, price: "2650.5", volume: "1.5" },
    });
    ws.receive({ cmd_id: 22001, seq_id: 1 }); // heartbeat tra loi: bo qua
    ws.receive("{khong phai json");
    expect(ticks).toEqual([{ symbol: "XAUUSD", ts: now - 50, last: 2650.5, volume: 1.5 }]);
    expect(p.lastTickAt).toBe(now - 50);
    expect(p.lastLatencyMs).toBeGreaterThanOrEqual(0);
    expect(p.lastLatencyMs).toBeLessThan(10_000);
    off();
    expect(ws.closed).toBe(true);
  });

  it("heartbeat cmd 22000 duoc gui moi 10s", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const off = p.subscribe(["XAUUSD"], () => undefined);
    const ws = FakeWebSocket.instances[0]!;
    ws.open();
    expect(ws.sent).toHaveLength(1);
    vi.advanceTimersByTime(10_000);
    expect(ws.sent).toHaveLength(2);
    expect((JSON.parse(ws.sent[1] ?? "{}") as { cmd_id?: number }).cmd_id).toBe(22000);
    off();
  });

  it("reconnect: close -> reconnecting -> sau backoff mo socket moi + subscribe lai toan bo", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    const off = p.subscribe(["XAUUSD"], () => undefined);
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
    expect((JSON.parse(ws2.sent[0] ?? "{}") as { cmd_id?: number }).cmd_id).toBe(22004);
    off();
  });

  it("unsubscribe khi dang cho reconnect thi huy timer, khong mo socket moi", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const off = p.subscribe(["XAUUSD"], () => undefined);
    const ws1 = FakeWebSocket.instances[0]!;
    ws1.open();
    ws1.triggerClose();
    off();
    vi.advanceTimersByTime(30_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});

describe("AllTickProvider — history HTF (V11-1b §2, O-V11-1b-2 da xac minh)", () => {
  function parseQuery(url: string): { kline_type?: number } {
    return (
      (
        JSON.parse(decodeURIComponent(url.split("/v1/kline/")[1] ?? "{}")) as {
          data?: { kline_type?: number };
        }
      ).data ?? {}
    );
  }

  it("map kline_type: 1h->5, 4h->7, 1day->8 (tai lieu AllTick chinh thuc)", async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return jsonResponse(200, { ret: 200, msg: "ok", data: { kline_list: [] } });
    };
    const p = makeProvider({ fetchImpl });
    await p.history("XAUUSD", "1h", T0, T0 + 3_600_000);
    expect(parseQuery(urls[0] ?? "").kline_type).toBe(5);
    urls.length = 0;
    await p.history("XAUUSD", "4h", T0, T0 + 14_400_000);
    expect(parseQuery(urls[0] ?? "").kline_type).toBe(7);
    urls.length = 0;
    await p.history("XAUUSD", "1day", T0, T0 + 86_400_000);
    expect(parseQuery(urls[0] ?? "").kline_type).toBe(8);
  });

  it("600 nen H1 = 2 calls AllTick (500 nen/call, phan trang nguoc)", async () => {
    const urls: string[] = [];
    const page1 = Array.from({ length: 500 }, (_, i) => ({
      timestamp: T0 + (i + 100) * 3_600_000,
      open: "4000",
      close: "4001",
      high: "4002",
      low: "3999",
      volume: "1",
    }));
    const page2 = Array.from({ length: 100 }, (_, i) => ({
      timestamp: T0 + i * 3_600_000,
      open: "4000",
      close: "4001",
      high: "4002",
      low: "3999",
      volume: "1",
    }));
    const fetchImpl = async (url: string) => {
      urls.push(url);
      const list = urls.length === 1 ? page1 : page2;
      return jsonResponse(200, { ret: 200, msg: "ok", data: { kline_list: list } });
    };
    const p = makeProvider({ fetchImpl });
    const candles = await p.history("XAUUSD", "1h", T0, T0 + 600 * 3_600_000);
    expect(urls).toHaveLength(2);
    expect(candles).toHaveLength(600);
    expect(parseQuery(urls[0] ?? "").kline_type).toBe(5);
    expect(parseQuery(urls[1] ?? "").kline_type).toBe(5);
  });
});
