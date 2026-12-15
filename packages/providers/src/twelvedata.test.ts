import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TwelveDataProvider } from "./twelvedata.js";
import type { WsSubscribeStatus } from "@goldpulse/core";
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

  triggerClose(code?: number, reason?: string): void {
    this.closed = true;
    // Hotfix WS (ADR-0050): onclose nhan {code, reason} nhu
    // CloseEvent that (truoc day chi {}).
    this.onclose?.({ code, reason });
  }

  /** Gia lap loi socket (onerror khong mang code — nhu mang that). */
  triggerError(): void {
    this.onerror?.({});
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

const TEST_KEY = "test-key";
const keyStore: ApiKeyStore = { getKey: async () => TEST_KEY };
const emptyStore: ApiKeyStore = { getKey: async () => null };

function makeProvider(
  opts: {
    store?: ApiKeyStore;
    fetchImpl?: (url: string) => Promise<Response>;
    onSubscribeStatus?: (status: WsSubscribeStatus) => void;
  } = {},
): TwelveDataProvider {
  return new TwelveDataProvider({
    apiKeyStore: opts.store ?? keyStore,
    onSubscribeStatus: opts.onSubscribeStatus,
    fetchImpl: (opts.fetchImpl ?? (async () => jsonResponse(200, {}))) as unknown as typeof fetch,
    webSocketFactory: ((url: string) => new FakeWebSocket(url)) as unknown as (
      url: string,
    ) => WebSocket,
  });
}

const T0 = Date.UTC(2026, 10, 29, 0, 0, 0); // 2026-11-29 00:00:00 UTC

describe("TwelveDataProvider", () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("symbols() mac dinh chua XAUUSD, XAGUSD", async () => {
    const p = makeProvider();
    expect(await p.symbols()).toEqual(["XAUUSD", "XAGUSD"]);
  });

  it("constructor throw khi base khong phai https/wss", () => {
    expect(
      () => new TwelveDataProvider({ apiKeyStore: keyStore, restBase: "http://x.test" }),
    ).toThrow();
    expect(
      () => new TwelveDataProvider({ apiKeyStore: keyStore, wsBase: "ws://x.test" }),
    ).toThrow();
  });

  it("thieu key -> connect throw loi ro rang, message KHONG chua key", async () => {
    const p = makeProvider({ store: emptyStore });
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    await expect(p.connect()).rejects.toThrow("Chua cau hinh API key Twelve Data");
    expect(states).toContain("down");
  });

  it("thieu key -> history/serverTime/subscribe throw loi ro rang", async () => {
    const p = makeProvider({ store: emptyStore });
    await expect(p.history("XAUUSD", "1m", T0, T0 + 60_000)).rejects.toThrow(
      "Chua cau hinh API key Twelve Data",
    );
    await expect(p.serverTime()).rejects.toThrow("Chua cau hinh API key Twelve Data");
    expect(() => p.subscribe(["XAUUSD"], () => undefined)).toThrow(
      "Chua cau hinh API key Twelve Data",
    );
  });

  it("connect co key thanh cong, khong emit connected truoc khi WS mo", async () => {
    const p = makeProvider();
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    await p.connect();
    expect(states).not.toContain("connected");
  });

  it("history map dung, dao chieu giam->tang, parse datetime UTC, volume thieu -> 0", async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return jsonResponse(200, {
        values: [
          {
            datetime: "2026-11-29 00:02:00",
            open: "2652",
            high: "2655",
            low: "2650",
            close: "2654",
          },
          {
            datetime: "2026-11-29 00:01:00",
            open: "2650",
            high: "2653",
            low: "2649",
            close: "2652",
            volume: "12",
          },
          {
            datetime: "2026-11-29 00:00:00",
            open: "2648",
            high: "2651",
            low: "2647",
            close: "2650",
            volume: "10",
          },
        ],
      });
    };
    const p = makeProvider({ fetchImpl });
    const candles = await p.history("XAUUSD", "1m", T0, T0 + 120_000);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("symbol=XAU%2FUSD");
    expect(urls[0]).toContain("interval=1min");
    expect(urls[0]).toContain("outputsize=3");
    expect(urls[0]).toContain(`apikey=${TEST_KEY}`);
    expect(candles).toEqual([
      { ts: T0, o: 2648, h: 2651, l: 2647, c: 2650, v: 10, closed: true, volumeKind: "unknown" },
      {
        ts: T0 + 60_000,
        o: 2650,
        h: 2653,
        l: 2649,
        c: 2652,
        v: 12,
        closed: true,
        volumeKind: "unknown",
      },
      {
        ts: T0 + 120_000,
        o: 2652,
        h: 2655,
        l: 2650,
        c: 2654,
        v: 0,
        closed: true,
        volumeKind: "unknown",
      },
    ]);
  });

  it("D1: datetime chi ngay 'YYYY-MM-DD' parse ra 00:00:00 UTC, tra du 600 nen (slice H1/D1 §10 (a))", async () => {
    // Twelve Data tra nen 1day dang date-only (khong co gio). Parser cu
    // doi "YYYY-MM-DD HH:MM:SS" -> NaN -> loc het -> D1 0/600.
    // 600 dong date-only lien tuc ket thuc 2026-11-27 phai tra du 600 nen.
    const rows: Array<Record<string, string>> = [];
    const endDay = Date.UTC(2026, 10, 27);
    const startDay = endDay - 599 * 86_400_000;
    for (let i = 0; i < 600; i += 1) {
      const d = new Date(startDay + i * 86_400_000);
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, "0");
      const day = String(d.getUTCDate()).padStart(2, "0");
      rows.push({
        datetime: `${y}-${m}-${day}`,
        open: "2650",
        high: "2655",
        low: "2648",
        close: "2652",
      });
    }
    const fetchImpl = async () => jsonResponse(200, { values: rows });
    const p = makeProvider({ fetchImpl });
    const candles = await p.history("XAUUSD", "1day", startDay, endDay);
    expect(candles).toHaveLength(600);
    expect(candles[0]?.ts).toBe(startDay);
    expect(candles[599]?.ts).toBe(endDay);
    expect(candles.every((c) => c.closed === true)).toBe(true);
    expect(candles.every((c) => Number.isFinite(c.ts))).toBe(true);
  });

  it("history loc ve [from, to]", async () => {
    const fetchImpl = async () =>
      jsonResponse(200, {
        values: [
          { datetime: "2026-11-29 00:02:00", open: "1", high: "1", low: "1", close: "1" },
          { datetime: "2026-11-29 00:01:00", open: "1", high: "1", low: "1", close: "1" },
          { datetime: "2026-11-29 00:00:00", open: "1", high: "1", low: "1", close: "1" },
        ],
      });
    const p = makeProvider({ fetchImpl });
    const candles = await p.history("XAUUSD", "1m", T0 + 60_000, T0 + 60_000);
    expect(candles).toHaveLength(1);
    expect(candles[0]?.ts).toBe(T0 + 60_000);
  });

  it("payload loi {code 429, message} -> HttpError code 429", async () => {
    const fetchImpl = async () => jsonResponse(200, { code: 429, message: "Too many requests" });
    const p = makeProvider({ fetchImpl });
    await expect(p.history("XAUUSD", "1m", T0, T0 + 60_000)).rejects.toMatchObject({
      name: "HttpError",
      status: 429,
      message: "Too many requests",
    });
  });

  it("serverTime qua /quote, parse datetime UTC", async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return jsonResponse(200, { datetime: "2026-11-29 00:05:30", close: "2655" });
    };
    const p = makeProvider({ fetchImpl });
    await expect(p.serverTime()).resolves.toBe(Date.UTC(2026, 10, 29, 0, 5, 30));
    expect(urls[0]).toContain("/quote?symbol=XAU%2FUSD");
    expect(urls[0]).toContain("interval=1min");
  });

  it("serverTime uu tien timestamp (epoch UTC) hon datetime dia phuong (GĐ6, ADR-0025)", async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      // datetime la gio san (~11h lech neu parse nhu UTC), timestamp la gio UTC that.
      return jsonResponse(200, {
        datetime: "2026-11-29 11:05:30",
        timestamp: Date.UTC(2026, 10, 29, 0, 5, 30) / 1000,
        close: "2655",
      });
    };
    const p = makeProvider({ fetchImpl });
    await expect(p.serverTime()).resolves.toBe(Date.UTC(2026, 10, 29, 0, 5, 30));
    expect(urls[0]).toContain("timezone=UTC");
  });

  it("serverTime chap nhan timestamp dang chuoi so", async () => {
    const fetchImpl = async () =>
      jsonResponse(200, {
        datetime: "2026-11-29 11:05:30",
        timestamp: String(Date.UTC(2026, 10, 29, 0, 5, 30) / 1000),
        close: "2655",
      });
    const p = makeProvider({ fetchImpl });
    await expect(p.serverTime()).resolves.toBe(Date.UTC(2026, 10, 29, 0, 5, 30));
  });

  it("subscribe: WS gui dung message subscribe, parse price event (giay -> ms), bo qua event khac", async () => {
    const p = makeProvider();
    await p.connect();
    const ticks: Array<{ symbol: string; ts: number; last: number; bid?: number; ask?: number }> =
      [];
    const off = p.subscribe(["XAUUSD", "XAGUSD"], (t) => ticks.push(t));
    expect(FakeWebSocket.instances).toHaveLength(1);
    const ws = FakeWebSocket.instances[0]!;
    expect(ws.url).toBe(`wss://ws.twelvedata.com/v1/quotes/price?apikey=${TEST_KEY}`);
    ws.open();
    expect(JSON.parse(ws.sent[0] ?? "{}")).toEqual({
      action: "subscribe",
      params: { symbols: "XAU/USD,XAG/USD" },
    });
    const tsSec = Math.floor(Date.now() / 1000) - 1;
    ws.receive({
      event: "price",
      symbol: "XAU/USD",
      timestamp: tsSec,
      price: 2650.5,
      bid: 2650.4,
      ask: 2650.6,
    });
    ws.receive({ event: "subscribe-status", symbol: "XAU/USD", success: true });
    ws.receive({ event: "heartbeat" });
    ws.receive("{khong phai json");
    expect(ticks).toEqual([
      { symbol: "XAUUSD", ts: tsSec * 1000, last: 2650.5, bid: 2650.4, ask: 2650.6 },
    ]);
    expect(p.lastTickAt).toBe(tsSec * 1000);
    expect(p.lastLatencyMs).toBeGreaterThanOrEqual(0);
    expect(p.lastLatencyMs).toBeLessThan(10_000);
    off();
    expect(ws.closed).toBe(true);
  });

  it("subscribe-status: success/fail + message duoc day qua callback diagnostic, khong lo key", async () => {
    const statuses: WsSubscribeStatus[] = [];
    const p = makeProvider({ onSubscribeStatus: (st) => statuses.push(st) });
    await p.connect();
    const ticks: unknown[] = [];
    const off = p.subscribe(["XAUUSD", "XAGUSD"], (t) => ticks.push(t));
    const ws = FakeWebSocket.instances[0]!;
    ws.open();
    ws.receive({
      event: "subscribe-status",
      status: "ok",
      success: ["XAU/USD"],
      fails: ["XAG/USD"],
    });
    ws.receive({
      event: "subscribe-status",
      status: "error",
      success: [],
      fails: ["XAU/USD", "XAG/USD"],
      message: `Symbol not available for your plan (apikey=${TEST_KEY})`,
    });
    expect(statuses).toHaveLength(2);
    expect(statuses[0]).toMatchObject({
      status: "ok",
      success: ["XAU/USD"],
      fails: ["XAG/USD"],
      message: null,
    });
    expect(statuses[1]).toMatchObject({ status: "error", fails: ["XAU/USD", "XAG/USD"] });
    expect(statuses[1]?.message).toContain("Symbol not available");
    expect(statuses[1]?.message).not.toContain(TEST_KEY);
    expect(p.lastSubscribeStatus).toEqual(statuses[1]);
    // Event khong phai price khong tao tick.
    expect(ticks).toEqual([]);
    off();
  });

  it("heartbeat duoc gui moi 10s", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const off = p.subscribe(["XAUUSD"], () => undefined);
    const ws = FakeWebSocket.instances[0]!;
    ws.open();
    expect(ws.sent).toHaveLength(1);
    vi.advanceTimersByTime(10_000);
    expect(ws.sent).toHaveLength(2);
    expect(JSON.parse(ws.sent[1] ?? "{}")).toEqual({ action: "heartbeat" });
    vi.advanceTimersByTime(10_000);
    expect(ws.sent).toHaveLength(3);
    off();
  });

  it("reconnect: close -> reconnecting -> sau backoff mo socket moi + subscribe lai", async () => {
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
    expect(JSON.parse(ws2.sent[0] ?? "{}")).toEqual({
      action: "subscribe",
      params: { symbols: "XAU/USD" },
    });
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

  // ---- Hotfix WS (ADR-0050) ----

  /** Mo breaker: 5 lan rot nhanh lien tiep (delay 1s/2s/4s/8s giua cac lan). */
  function driveFiveFastDrops(): void {
    const delays = [1000, 2000, 4000, 8000];
    for (let i = 0; i < 5; i++) {
      const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;
      ws.open();
      ws.triggerClose(1006, "");
      if (i < 4) vi.advanceTimersByTime(delays[i]!);
    }
  }

  it("hotfix WS: rot nhanh x3 -> backoff 1s, 2s, 4s (khong reset o onopen)", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const off = p.subscribe(["XAUUSD"], () => undefined);
    const ws1 = FakeWebSocket.instances[0]!;
    ws1.open();
    ws1.triggerClose(1006, "");
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    const ws2 = FakeWebSocket.instances[1]!;
    ws2.open();
    ws2.triggerClose(1006, "");
    vi.advanceTimersByTime(1999);
    expect(FakeWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(3);
    const ws3 = FakeWebSocket.instances[2]!;
    ws3.open();
    ws3.triggerClose(1006, "");
    vi.advanceTimersByTime(3999);
    expect(FakeWebSocket.instances).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(4);
    off();
  });

  it("hotfix WS: mo, song 31s, dong -> delay 1s (reset sau on dinh)", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const off = p.subscribe(["XAUUSD"], () => undefined);
    const ws1 = FakeWebSocket.instances[0]!;
    ws1.open();
    ws1.triggerClose(1006, "");
    vi.advanceTimersByTime(1000);
    const ws2 = FakeWebSocket.instances[1]!;
    ws2.open();
    vi.advanceTimersByTime(31_000); // song 31s (> 30s on dinh)
    ws2.triggerClose(1006, "");
    vi.advanceTimersByTime(999);
    expect(FakeWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(3);
    off();
  });

  it("hotfix WS: dong khi chua tung mo -> delay tang dan (1s, 2s)", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const off = p.subscribe(["XAUUSD"], () => undefined);
    const ws1 = FakeWebSocket.instances[0]!;
    // Khong goi ws1.open() — socket loi ngay truoc khi mo.
    ws1.triggerError();
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    const ws2 = FakeWebSocket.instances[1]!;
    ws2.triggerError();
    vi.advanceTimersByTime(1999);
    expect(FakeWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(3);
    off();
  });

  it("hotfix WS: 5 rot nhanh -> circuit-open, khong mo socket trong 60s; het 60s -> tham do 1 lan", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    const off = p.subscribe(["XAUUSD"], () => undefined);
    driveFiveFastDrops();
    expect(states).toContain("circuit-open");
    expect(p.circuitState().open).toBe(true);
    const count = FakeWebSocket.instances.length;
    vi.advanceTimersByTime(59_000);
    expect(FakeWebSocket.instances).toHaveLength(count);
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(count + 1);
    off();
  });

  it("hotfix WS: tham do CO price + song > 30s -> dong breaker, counter ve 0; rot sau on dinh delay lai 1s", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const off = p.subscribe(["XAUUSD"], () => undefined);
    driveFiveFastDrops();
    expect(p.circuitState().open).toBe(true);
    vi.advanceTimersByTime(60_000);
    const probe = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;
    probe.open();
    expect(p.circuitState().open).toBe(true); // van mo trong luc tham do
    // Watchdog §10 Bo sung 2: tham do chi "dau" khi co >= 1 price
    // event — gui 1 price roi moi cho 30s.
    probe.receive({ event: "price", symbol: "XAU/USD", timestamp: 1795737600, price: 3777.29 });
    vi.advanceTimersByTime(31_000); // tham do song > 30s + co price -> breaker dong
    expect(p.circuitState().open).toBe(false);
    const count = FakeWebSocket.instances.length;
    probe.triggerClose(1006, "");
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(count + 1);
    off();
  });

  it("hotfix WS: tham do rot nhanh -> mo lai breaker 60s", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const off = p.subscribe(["XAUUSD"], () => undefined);
    driveFiveFastDrops();
    vi.advanceTimersByTime(60_000);
    const probe = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;
    probe.open();
    probe.triggerClose(1006, ""); // rot sau 0s -> nhanh
    expect(p.circuitState().open).toBe(true);
    const count = FakeWebSocket.instances.length;
    vi.advanceTimersByTime(59_000);
    expect(FakeWebSocket.instances).toHaveLength(count);
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(count + 1);
    off();
  });

  it("hotfix WS: unsubscribe khi breaker mo -> khong tham do", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const off = p.subscribe(["XAUUSD"], () => undefined);
    driveFiveFastDrops();
    expect(p.circuitState().open).toBe(true);
    const count = FakeWebSocket.instances.length;
    // Dong co chu y (unsubscribe) khong ghi de lastClose cua lan rot truoc.
    const lastCloseBefore = p.lastClose;
    expect(lastCloseBefore?.code).toBe(1006);
    off();
    vi.advanceTimersByTime(120_000);
    expect(FakeWebSocket.instances).toHaveLength(count);
    expect(p.circuitState().open).toBe(false);
    expect(p.lastClose).toEqual(lastCloseBefore);
  });

  it("hotfix WS: bat code/reason khi dong (1006, 1011, null/error)", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const off = p.subscribe(["XAUUSD"], () => undefined);
    const ws1 = FakeWebSocket.instances[0]!;
    ws1.open();
    expect(p.lastClose).toBeNull();
    ws1.triggerClose(1006, "");
    expect(p.lastClose?.code).toBe(1006);
    expect(p.lastClose?.reason).toBe("");
    expect(p.lastClose?.attempt).toBe(0);
    expect(p.lastClose?.atMs).toEqual(expect.any(Number));
    vi.advanceTimersByTime(1000);
    const ws2 = FakeWebSocket.instances[1]!;
    ws2.open();
    ws2.triggerClose(1011, "server error");
    expect(p.lastClose?.code).toBe(1011);
    expect(p.lastClose?.reason).toBe("server error");
    expect(p.lastClose?.attempt).toBe(1);
    vi.advanceTimersByTime(2000);
    const ws3 = FakeWebSocket.instances[2]!;
    ws3.open();
    // onerror: code null, reason "error".
    ws3.triggerError();
    expect(p.lastClose?.code).toBeNull();
    expect(p.lastClose?.reason).toBe("error");
    expect(p.lastClose?.attempt).toBe(2);
    off();
  });

  it("hotfix WS: subscribe moi reset backoff + fastDropCount + dong breaker", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const off1 = p.subscribe(["XAUUSD"], () => undefined);
    driveFiveFastDrops();
    expect(p.circuitState().open).toBe(true);
    off1();
    // Subscribe moi: breaker dong ngay, delay rot dau lai 1s.
    const off2 = p.subscribe(["XAUUSD"], () => undefined);
    expect(p.circuitState().open).toBe(false);
    const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;
    ws.open();
    ws.triggerClose(1006, "");
    const count = FakeWebSocket.instances.length;
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(count + 1);
    off2();
  });

  // ---- Hotfix watchdog im lang WS (§10) ----
  // Kiem tra im lang (30s, thi truong mo, connected) song o Hub
  // (checkSilence trong refreshStale) — o day chi kiem provider:
  // forceClose + Bo sung 1 (dong watchdog = rot nhanh) + Bo sung 2
  // (tham do phai co du lieu). Kiem tra Hub o market-data-hub.test.ts.

  it('watchdog §10: forceClose("ws-silence") -> dong socket, lastClose reason "ws-silence" + silence, backoff nhu rot that', async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    const off = p.subscribe(["XAUUSD"], () => undefined);
    const ws = FakeWebSocket.instances[0]!;
    ws.open();
    // FakeSocket khong mang ma dong (close() -> onclose({})): chi
    // kiem reason + co silence; ma 1000 chi quan sat duoc o WS that.
    p.forceClose("ws-silence");
    expect(ws.closed).toBe(true);
    expect(states).toContain("reconnecting");
    expect(p.lastClose?.reason).toBe("ws-silence");
    expect(p.lastClose?.silence).toBe(true);
    // Di qua handleSocketDown nhu rot that: sau backoff 1s mo socket moi.
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    const ws2 = FakeWebSocket.instances[1]!;
    ws2.open();
    // Reason cho xu ly chi xoa khi mo socket moi: rot thuong sau
    // do khong mang silence, reason ve "" (CloseEvent).
    ws2.triggerClose(1006, "");
    expect(p.lastClose?.reason).toBe("");
    expect(p.lastClose?.silence).toBeUndefined();
    off();
  });

  it("watchdog §10 Bo sung 1: 5 lan im lang lien tiep -> circuit-open, khong mo socket trong 60s", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    const off = p.subscribe(["XAUUSD"], () => undefined);
    // Moi chu ky: socket song 40s (> 30s on dinh) nhung 0 price —
    // Hub goi forceClose (mo phong o day). Lan dong PHAI tinh la
    // rot nhanh (Bo sung 1) chu khong reset bo dem vi "on dinh".
    // Backoff tang: 1s, 2s, 4s, 8s; lan thu 5 mo breaker.
    const backoffs = [1000, 2000, 4000, 8000];
    for (let i = 0; i < 5; i++) {
      const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;
      ws.open();
      vi.advanceTimersByTime(40_000);
      p.forceClose("ws-silence");
      expect(ws.closed).toBe(true);
      expect(p.lastClose?.silence).toBe(true);
      if (i < 4) {
        vi.advanceTimersByTime(backoffs[i]!);
        expect(FakeWebSocket.instances).toHaveLength(i + 2);
      }
    }
    expect(p.circuitState().open).toBe(true);
    expect(states).toContain("circuit-open");
    const count = FakeWebSocket.instances.length;
    vi.advanceTimersByTime(59_000);
    expect(FakeWebSocket.instances).toHaveLength(count);
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(count + 1);
    off();
  });

  it("watchdog §10 Bo sung 2: tham do im lang 30s -> mo lai breaker 60s", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    const off = p.subscribe(["XAUUSD"], () => undefined);
    driveFiveFastDrops();
    expect(p.circuitState().open).toBe(true);
    vi.advanceTimersByTime(60_000);
    const probe = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;
    probe.open();
    expect(p.circuitState().open).toBe(true); // van mo trong luc tham do
    vi.advanceTimersByTime(31_000); // tham do 0 price trong 30s -> mo lai breaker
    expect(p.circuitState().open).toBe(true);
    // Breaker mo lai 60s (tu luc tham do het 30s): chua mo socket
    // moi trong 59s ke tu do; het 60s thi mo tham do tiep theo.
    const count = FakeWebSocket.instances.length;
    vi.advanceTimersByTime(58_000);
    expect(FakeWebSocket.instances).toHaveLength(count);
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(count + 1);
    off();
  });

  it("O-E6 (follow-up PR #43): tham do im lang -> socket tham do bi dong, tick sau do khong duoc xu ly", async () => {
    vi.useFakeTimers();
    const onTick = vi.fn();
    const p = makeProvider();
    await p.connect();
    const off = p.subscribe(["XAUUSD"], onTick);
    driveFiveFastDrops();
    expect(p.circuitState().open).toBe(true);
    vi.advanceTimersByTime(60_000);
    const probe = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;
    probe.open();
    vi.advanceTimersByTime(31_000); // tham do 0 price trong 30s -> mo lai breaker + dong socket
    expect(p.circuitState().open).toBe(true);
    expect(probe.closed).toBe(true);
    // Tick den muon tren socket mo coi: khong duoc xu ly, khong lam
    // tham do ke tiep tuong la co du lieu.
    probe.receive({ event: "price", symbol: "XAU/USD", timestamp: 1795737600, price: 3777.29 });
    expect(onTick).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    const probe2 = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;
    probe2.open();
    vi.advanceTimersByTime(31_000); // tham do 2 cung 0 price -> breaker van mo
    expect(p.circuitState().open).toBe(true);
    off();
  });

  it("watchdog §10: forceClose khi chua co socket / sau unsubscribe -> khong lam gi, khong crash", async () => {
    vi.useFakeTimers();
    const p = makeProvider();
    await p.connect();
    // Chua subscribe: khong co socket — forceClose la no-op.
    expect(() => p.forceClose("ws-silence")).not.toThrow();
    const off = p.subscribe(["XAUUSD"], () => undefined);
    const ws = FakeWebSocket.instances[0]!;
    ws.open();
    off(); // unsubscribe dong socket + danh dau unsubscribed
    expect(ws.closed).toBe(true);
    expect(() => p.forceClose("ws-silence")).not.toThrow();
    expect(p.lastClose).toBeNull(); // dong co chu y khong ghi
    vi.advanceTimersByTime(120_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});

function headerResponse(status: number, body: unknown, creditsUsed: string | null): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) =>
        name === "api-credits-used" ? creditsUsed : name === "Retry-After" ? null : null,
    },
    json: async () => body,
  } as unknown as Response;
}

describe("TwelveDataProvider — history HTF (V11-1b §2)", () => {
  it("H1: interval=1h, outputsize chia theo bucket gio (600 nen = 601)", async () => {
    const urls: string[] = [];
    const p = makeProvider({
      fetchImpl: async (url: string) => {
        urls.push(url);
        return jsonResponse(200, { values: [] });
      },
    });
    const candles = await p.history("XAUUSD", "1h", T0, T0 + 600 * 3_600_000);
    expect(candles).toEqual([]);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("interval=1h");
    expect(urls[0]).toContain("outputsize=601");
  });

  it("H4: interval=4h; D1: interval=1day; outputsize chia theo bucket khung", async () => {
    const urls: string[] = [];
    const p = makeProvider({
      fetchImpl: async (url: string) => {
        urls.push(url);
        return jsonResponse(200, { values: [] });
      },
    });
    await p.history("XAUUSD", "4h", T0, T0 + 600 * 4 * 3_600_000);
    expect(urls[0]).toContain("interval=4h");
    expect(urls[0]).toContain("outputsize=601");
    urls.length = 0;
    await p.history("XAUUSD", "1day", T0, T0 + 600 * 86_400_000);
    expect(urls[0]).toContain("interval=1day");
    expect(urls[0]).toContain("outputsize=601");
  });

  it("D-26: 6000 nen M1 = 2 calls (5000 + 1000), moi chunk co start_date/end_date", async () => {
    const urls: string[] = [];
    const p = makeProvider({
      fetchImpl: async (url: string) => {
        urls.push(url);
        return jsonResponse(200, { values: [] });
      },
    });
    await p.history("XAUUSD", "1m", T0, T0 + 6000 * 60_000);
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain("outputsize=5000");
    expect(urls[0]).toContain("start_date=");
    expect(urls[0]).toContain("end_date=");
    expect(urls[1]).toContain("outputsize=1001");
    expect(urls[1]).toContain("start_date=");
    // Chunk 1 bat dau dung T0; chunk 2 bat dau sau 5000 phut.
    expect(urls[0]).toContain("start_date=2026-11-29%2000%3A00%3A00");
    expect(urls[1]).toContain("start_date=2026-12-02%2011%3A20%3A00");
  });

  it("4999 phut M1 dung 1 call (outputsize=5000, khong start_date); 5000 phut can 5001 nen -> chia chunk", async () => {
    const urls: string[] = [];
    const p = makeProvider({
      fetchImpl: async (url: string) => {
        urls.push(url);
        return jsonResponse(200, { values: [] });
      },
    });
    await p.history("XAUUSD", "1m", T0, T0 + 4999 * 60_000);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("outputsize=5000");
    expect(urls[0]).not.toContain("start_date=");
    urls.length = 0;
    await p.history("XAUUSD", "1m", T0, T0 + 5000 * 60_000);
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain("outputsize=5000");
    expect(urls[1]).toContain("outputsize=1");
  });

  it("M7: doc header api-credits-used; khong co header thi null (khong bia)", async () => {
    const p = makeProvider({
      fetchImpl: async () => headerResponse(200, { values: [] }, "7"),
    });
    expect(p.lastCreditsUsedHeader()).toBeNull();
    await p.history("XAUUSD", "1m", T0, T0 + 60_000);
    expect(p.lastCreditsUsedHeader()).toBe(7);
    const p2 = makeProvider({
      fetchImpl: async () => headerResponse(200, { values: [] }, null),
    });
    await p2.history("XAUUSD", "1m", T0, T0 + 60_000);
    expect(p2.lastCreditsUsedHeader()).toBeNull();
    const p3 = makeProvider({
      fetchImpl: async () => headerResponse(200, { values: [] }, "khong-phai-so"),
    });
    await p3.history("XAUUSD", "1m", T0, T0 + 60_000);
    expect(p3.lastCreditsUsedHeader()).toBeNull();
  });
});
