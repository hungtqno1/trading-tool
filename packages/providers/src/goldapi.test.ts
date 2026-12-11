import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoldApiProvider } from "./goldapi.js";
import type { ApiKeyStore } from "./base.js";

function jsonResponse(status: number, body: unknown, retryAfter?: string): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name === "Retry-After" ? (retryAfter ?? null) : null) },
    json: async () => body,
  } as unknown as Response;
}

const TEST_KEY = "test-goldapi-key";
const keyStore: ApiKeyStore = { getKey: async () => TEST_KEY };
const emptyStore: ApiKeyStore = { getKey: async () => null };

function makeProvider(
  opts: {
    store?: ApiKeyStore;
    fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
    pollIntervalMs?: number;
  } = {},
): GoldApiProvider {
  return new GoldApiProvider({
    apiKeyStore: opts.store ?? keyStore,
    fetchImpl: (opts.fetchImpl ?? (async () => jsonResponse(200, {}))) as unknown as typeof fetch,
    pollIntervalMs: opts.pollIntervalMs ?? 60_000,
  });
}

describe("GoldApiProvider", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("symbols() mac dinh chua XAUUSD", async () => {
    const p = makeProvider();
    expect(await p.symbols()).toEqual(["XAUUSD"]);
  });

  it("constructor throw khi base khong phai https hoac pollIntervalMs <= 0", () => {
    expect(
      () => new GoldApiProvider({ apiKeyStore: keyStore, restBase: "http://x.test" }),
    ).toThrow();
    expect(() => new GoldApiProvider({ apiKeyStore: keyStore, pollIntervalMs: 0 })).toThrow();
  });

  it("thieu key -> connect/serverTime/subscribe throw loi ro rang", async () => {
    const p = makeProvider({ store: emptyStore });
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    await expect(p.connect()).rejects.toThrow("Chua cau hinh API key goldapi.dev");
    await expect(p.serverTime()).rejects.toThrow("Chua cau hinh API key goldapi.dev");
    expect(() => p.subscribe(["XAUUSD"], () => undefined)).toThrow(
      "Chua cau hinh API key goldapi.dev",
    );
    expect(states).toContain("down");
  });

  it("connect co key thanh cong, khong emit connected truoc khi poll co gia", async () => {
    const p = makeProvider();
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    await p.connect();
    expect(states).not.toContain("connected");
  });

  it("serverTime qua GET /price/XAU/USD: header X-API-Key, timestamp giay -> ms", async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      return jsonResponse(200, {
        timestamp: 1_700_000_000,
        metal: "XAU",
        currency: "USD",
        price: 2650.5,
        price_gram_24k: 85.2,
      });
    };
    const p = makeProvider({ fetchImpl });
    await expect(p.serverTime()).resolves.toBe(1_700_000_000_000);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe("https://goldapi.dev/api/v1/price/XAU/USD");
    expect((seen[0]?.init?.headers as Record<string, string>)["X-API-Key"]).toBe(TEST_KEY);
  });

  it("history() luon throw loi ro rang: goi free khong co OHLC, khong bia nen", async () => {
    const p = makeProvider();
    await expect(p.history("XAUUSD", "1m", 0, 60_000)).rejects.toThrow(
      "Goi free khong ho tro lich su OHLC",
    );
  });

  it("subscribe: poll ngay + moi 60s, emit connected sau poll dau, tick dung gia + ts", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      calls += 1;
      urls.push(url);
      return jsonResponse(200, { timestamp: 1_700_000_000, price: 2650.5 });
    };
    const p = makeProvider({ fetchImpl });
    await p.connect();
    const ticks: Array<{ symbol: string; ts: number; last: number }> = [];
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    const off = p.subscribe(["XAUUSD"], (t) => ticks.push(t));
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);
    expect(urls[0]).toBe("https://goldapi.dev/api/v1/price/XAU/USD");
    expect(states).toContain("connected");
    expect(ticks).toEqual([{ symbol: "XAUUSD", ts: 1_700_000_000_000, last: 2650.5 }]);
    expect(p.lastTickAt).toBe(1_700_000_000_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toBe(2);
    off();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toBe(2); // dung poll sau unsubscribe
  });

  it("subscribe: poll loi -> reconnecting, poll sau khoi phuc thi co tick", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      if (calls === 1) return jsonResponse(404, {});
      return jsonResponse(200, { timestamp: 1_700_000_000, price: 2651 });
    };
    const p = makeProvider({ fetchImpl });
    await p.connect();
    const ticks: Array<{ symbol: string; ts: number; last: number }> = [];
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    const off = p.subscribe(["XAUUSD"], (t) => ticks.push(t));
    await vi.advanceTimersByTimeAsync(0);
    expect(states).toContain("reconnecting");
    expect(states).not.toContain("connected");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(states).toContain("connected");
    expect(ticks).toEqual([{ symbol: "XAUUSD", ts: 1_700_000_000_000, last: 2651 }]);
    off();
  });

  it("fetchSpot (lat 2): dung URL /price/XAU/USD + header X-API-Key, tra price/ts", async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      return jsonResponse(200, { price: 3788.5, timestamp: 1_700_000_000 });
    };
    const p = makeProvider({ fetchImpl });
    await expect(p.fetchSpot("XAUUSD")).resolves.toEqual({
      price: 3788.5,
      ts: 1_700_000_000_000,
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe("https://goldapi.dev/api/v1/price/XAU/USD");
    expect((seen[0]?.init?.headers as Record<string, string>)["X-API-Key"]).toBe(TEST_KEY);
  });

  it("fetchSpot loi 429: khong retry (ngan sach Free), throw HttpError 429", async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return jsonResponse(429, {}, "60");
    };
    const p = makeProvider({ fetchImpl });
    await expect(p.fetchSpot("XAGUSD")).rejects.toMatchObject({ name: "HttpError", status: 429 });
    expect(calls).toBe(1);
  });
});
