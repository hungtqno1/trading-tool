import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OandaProvider } from "./oanda.js";
import type { ApiKeyStore } from "./base.js";

function jsonResponse(status: number, body: unknown, retryAfter?: string): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name === "Retry-After" ? (retryAfter ?? null) : null) },
    json: async () => body,
  } as unknown as Response;
}

/** Response co body la ReadableStream chua cac dong JSON (mo phong pricing stream). */
function streamResponse(lines: string[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of lines) {
        controller.enqueue(new TextEncoder().encode(`${line}\n`));
      }
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { "Content-Type": "application/json" } });
}

const TEST_KEY = "test-oanda-token";
const TEST_ACCOUNT = "001-001-1234567-001";
const keyStore: ApiKeyStore = { getKey: async () => TEST_KEY };
const emptyStore: ApiKeyStore = { getKey: async () => null };

function makeProvider(
  opts: {
    store?: ApiKeyStore;
    accountId?: string | null;
    fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  } = {},
): OandaProvider {
  return new OandaProvider({
    apiKeyStore: opts.store ?? keyStore,
    accountId: opts.accountId === undefined ? TEST_ACCOUNT : (opts.accountId ?? undefined),
    fetchImpl: (opts.fetchImpl ?? (async () => jsonResponse(200, {}))) as unknown as typeof fetch,
  });
}

const T0 = Date.UTC(2026, 10, 29, 0, 0, 0); // 2026-11-29 00:00:00 UTC
const T0_ISO = "2026-11-29T00:00:00.000Z";

describe("OandaProvider", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("symbols() mac dinh chua XAUUSD, EURUSD", async () => {
    const p = makeProvider();
    expect(await p.symbols()).toEqual(["XAUUSD", "XAGUSD", "EURUSD", "GBPUSD"]);
  });

  it("constructor throw khi base khong phai https", () => {
    expect(() => new OandaProvider({ apiKeyStore: keyStore, restBase: "http://x.test" })).toThrow();
    expect(
      () => new OandaProvider({ apiKeyStore: keyStore, streamBase: "http://x.test" }),
    ).toThrow();
  });

  it("thieu key -> connect/history/serverTime/subscribe throw loi ro rang", async () => {
    const p = makeProvider({ store: emptyStore });
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    await expect(p.connect()).rejects.toThrow("Chua cau hinh API key OANDA");
    await expect(p.history("XAUUSD", "1m", T0, T0 + 60_000)).rejects.toThrow(
      "Chua cau hinh API key OANDA",
    );
    await expect(p.serverTime()).rejects.toThrow("Chua cau hinh API key OANDA");
    expect(() => p.subscribe(["XAUUSD"], () => undefined)).toThrow("Chua cau hinh API key OANDA");
    expect(states).toContain("down");
  });

  it("thieu accountId -> subscribe throw loi ro rang, nhung history van chay (khong can accountID)", async () => {
    const fetchImpl = async () =>
      jsonResponse(200, {
        candles: [
          {
            time: T0_ISO,
            volume: 3,
            complete: true,
            bid: { o: "2650", h: "2651", l: "2649", c: "2650.5" },
          },
        ],
      });
    const p = makeProvider({ accountId: null, fetchImpl });
    await p.connect();
    expect(() => p.subscribe(["XAUUSD"], () => undefined)).toThrow("Chua cau hinh accountID OANDA");
    const candles = await p.history("XAUUSD", "1m", T0, T0);
    expect(candles).toHaveLength(1);
  });

  it("connect co key thanh cong, khong emit connected truoc khi stream mo", async () => {
    const p = makeProvider();
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    await p.connect();
    expect(states).not.toContain("connected");
  });

  it("history: goi /v3/instruments/XAU_USD/candles price=B, map bid OHLC, closed=complete", async () => {
    const urls: string[] = [];
    const seenHeaders: Array<Record<string, string> | undefined> = [];
    const fetchImpl = async (url: string, init?: RequestInit) => {
      urls.push(url);
      seenHeaders.push(init?.headers as Record<string, string> | undefined);
      return jsonResponse(200, {
        candles: [
          {
            time: "2026-11-29T00:01:00.000Z",
            volume: 5,
            complete: true,
            bid: { o: "2650", h: "2653", l: "2649", c: "2652" },
          },
          {
            time: "2026-11-29T00:00:00.000Z",
            volume: 4,
            complete: true,
            bid: { o: "2648", h: "2651", l: "2647", c: "2650" },
          },
          {
            time: "2026-11-29T00:02:00.000Z",
            volume: 0,
            complete: false,
            bid: { o: "2652", h: "2654", l: "2651", c: "2653" },
          },
        ],
      });
    };
    const p = makeProvider({ fetchImpl });
    const candles = await p.history("XAUUSD", "1m", T0, T0 + 120_000);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toBe(
      "https://api-fxpractice.oanda.com/v3/instruments/XAU_USD/candles" +
        "?granularity=M1&price=B&count=3" +
        `&from=${encodeURIComponent(T0_ISO)}&to=${encodeURIComponent("2026-11-29T00:02:00.000Z")}`,
    );
    expect(seenHeaders[0]?.Authorization).toBe(`Bearer ${TEST_KEY}`);
    expect(candles).toEqual([
      { ts: T0, o: 2648, h: 2651, l: 2647, c: 2650, v: 4, closed: true, volumeKind: "tick" },
      {
        ts: T0 + 60_000,
        o: 2650,
        h: 2653,
        l: 2649,
        c: 2652,
        v: 5,
        closed: true,
        volumeKind: "tick",
      },
      {
        ts: T0 + 120_000,
        o: 2652,
        h: 2654,
        l: 2651,
        c: 2653,
        v: 0,
        closed: false,
        volumeKind: "tick",
      },
    ]);
  });

  it("history phan trang khi khoang > 5000 nen (count toi da 5000)", async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      if (urls.length === 1) {
        return jsonResponse(200, {
          candles: [
            {
              time: "2026-11-29T00:00:00.000Z",
              volume: 1,
              complete: true,
              bid: { o: "1", h: "1", l: "1", c: "1" },
            },
          ],
        });
      }
      return jsonResponse(200, { candles: [] });
    };
    const p = makeProvider({ fetchImpl });
    const to = T0 + 6000 * 60_000;
    await p.history("XAUUSD", "1m", T0, to);
    expect(urls[0]).toContain("count=5000");
    expect(urls[1]).toContain(`from=${encodeURIComponent("2026-11-29T00:00:00.001Z")}`);
  });

  it("serverTime qua candles count=1, khong can accountID", async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return jsonResponse(200, {
        candles: [
          {
            time: "2026-11-29T00:05:00.000Z",
            volume: 1,
            complete: false,
            bid: { o: "2655", h: "2655", l: "2655", c: "2655" },
          },
        ],
      });
    };
    const p = makeProvider({ fetchImpl });
    await expect(p.serverTime()).resolves.toBe(Date.UTC(2026, 10, 29, 0, 5, 0));
    expect(urls[0]).toBe(
      "https://api-fxpractice.oanda.com/v3/instruments/XAU_USD/candles" +
        "?granularity=M1&price=B&count=1",
    );
  });

  it("subscribe: pricing stream parse PRICE (mid = (bid+ask)/2), bo qua HEARTBEAT + dong loi", async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return streamResponse([
        JSON.stringify({ type: "HEARTBEAT", time: "2026-11-29T00:00:00.000000000Z" }),
        JSON.stringify({
          type: "PRICE",
          instrument: "XAU_USD",
          time: "2026-11-29T00:00:01.000000000Z",
          bids: [{ price: "2650.4", liquidity: 100 }],
          asks: [{ price: "2650.6", liquidity: 100 }],
        }),
        "{khong phai json",
        JSON.stringify({
          type: "PRICE",
          instrument: "EUR_USD",
          time: "2026-11-29T00:00:02.000000000Z",
          bids: [{ price: "1.1600", liquidity: 100 }],
          asks: [{ price: "1.1602", liquidity: 100 }],
        }),
      ]);
    };
    const p = makeProvider({ fetchImpl });
    await p.connect();
    const ticks: Array<{ symbol: string; ts: number; last: number; bid?: number; ask?: number }> =
      [];
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    const off = p.subscribe(["XAUUSD", "EURUSD"], (t) => ticks.push(t));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(urls[0]).toBe(
      "https://stream-fxpractice.oanda.com/v3/accounts/" +
        `${encodeURIComponent(TEST_ACCOUNT)}/pricing/stream?instruments=XAU_USD%2CEUR_USD`,
    );
    expect(states).toContain("connected");
    expect(ticks).toEqual([
      {
        symbol: "XAUUSD",
        ts: Date.UTC(2026, 10, 29, 0, 0, 1),
        last: 2650.5,
        bid: 2650.4,
        ask: 2650.6,
      },
      {
        symbol: "EURUSD",
        ts: Date.UTC(2026, 10, 29, 0, 0, 2),
        last: 1.1601,
        bid: 1.16,
        ask: 1.1602,
      },
    ]);
    expect(p.lastTickAt).toBe(Date.UTC(2026, 10, 29, 0, 0, 2));
    off();
  });

  it("stream ket thuc -> reconnecting -> sau backoff mo stream moi", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return streamResponse([
        JSON.stringify({
          type: "PRICE",
          instrument: "XAU_USD",
          time: "2026-11-29T00:00:01.000000000Z",
          bids: [{ price: "2650.4" }],
          asks: [{ price: "2650.6" }],
        }),
      ]);
    };
    const p = makeProvider({ fetchImpl });
    await p.connect();
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    const ticks: Array<{ symbol: string }> = [];
    const off = p.subscribe(["XAUUSD"], (t) => ticks.push(t));
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);
    expect(states).toContain("connected");
    // Stream dong (het dong) -> reconnecting, sau 1000ms mo lai.
    await vi.advanceTimersByTimeAsync(0);
    expect(states).toContain("reconnecting");
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toBe(2);
    off();
  });

  it("unsubscribe huy stream, khong mo stream moi", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return streamResponse([]);
    };
    const p = makeProvider({ fetchImpl });
    await p.connect();
    const off = p.subscribe(["XAUUSD"], () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);
    off();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls).toBe(1);
  });
});
