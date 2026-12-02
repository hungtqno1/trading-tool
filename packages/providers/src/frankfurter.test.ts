import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FrankfurterProvider } from "./frankfurter.js";

function jsonResponse(status: number, body: unknown, retryAfter?: string): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name === "Retry-After" ? (retryAfter ?? null) : null) },
    json: async () => body,
  } as unknown as Response;
}

function makeProvider(
  opts: {
    fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
    pollIntervalMs?: number;
  } = {},
): FrankfurterProvider {
  return new FrankfurterProvider({
    fetchImpl: (opts.fetchImpl ?? (async () => jsonResponse(200, {}))) as unknown as typeof fetch,
    pollIntervalMs: opts.pollIntervalMs ?? 86_400_000,
  });
}

const DAY1 = Date.UTC(2026, 10, 27); // 2026-11-27
const DAY2 = Date.UTC(2026, 10, 28);
const DAY3 = Date.UTC(2026, 10, 29);

describe("FrankfurterProvider", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("symbols() mac dinh chua EURUSD, GBPUSD", async () => {
    const p = makeProvider();
    expect(await p.symbols()).toEqual(["EURUSD", "GBPUSD"]);
  });

  it("constructor throw khi base khong phai https hoac pollIntervalMs <= 0", () => {
    expect(() => new FrankfurterProvider({ restBase: "http://x.test" })).toThrow();
    expect(() => new FrankfurterProvider({ pollIntervalMs: 0 })).toThrow();
  });

  it("connect qua /v2/rates khong can key, khong emit connected truoc khi poll co gia", async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      return jsonResponse(200, { base: "USD", date: "2026-11-27", rates: { EUR: 0.86 } });
    };
    const p = makeProvider({ fetchImpl });
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    await p.connect();
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe("https://api.frankfurter.dev/v2/rates?base=USD&quotes=EUR");
    expect(seen[0]?.init?.headers).toBeUndefined();
    expect(states).not.toContain("connected");
  });

  it("connect that bai (404, khong retry) -> down + throw", async () => {
    const p = makeProvider({ fetchImpl: async () => jsonResponse(404, {}) });
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    await expect(p.connect()).rejects.toMatchObject({ name: "HttpError", status: 404 });
    expect(states).toContain("down");
  });

  it("serverTime tra 00:00 UTC cua ngay ty gia moi nhat", async () => {
    const fetchImpl = async () =>
      jsonResponse(200, { amount: 1, base: "EUR", date: "2026-11-28", quote: "USD", rate: 1.16 });
    const p = makeProvider({ fetchImpl });
    await expect(p.serverTime()).resolves.toBe(DAY2);
  });

  it("history: /v2/rates?from&to tra nen NGAY (o=h=l=c=ty gia), sap xep tang dan, loc [from, to]", async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return jsonResponse(200, {
        base: "EUR",
        start_date: "2026-11-27",
        end_date: "2026-11-29",
        rates: {
          "2026-11-29": { USD: 1.162 },
          "2026-11-27": { USD: 1.158 },
          "2026-11-28": { USD: 1.16 },
        },
      });
    };
    const p = makeProvider({ fetchImpl });
    const candles = await p.history("EURUSD", "1day", DAY1, DAY3);
    expect(urls[0]).toBe(
      "https://api.frankfurter.dev/v2/rates?from=2026-11-27&to=2026-11-29&base=EUR&quotes=USD",
    );
    expect(candles).toEqual([
      { ts: DAY1, o: 1.158, h: 1.158, l: 1.158, c: 1.158, v: 0, closed: true },
      { ts: DAY2, o: 1.16, h: 1.16, l: 1.16, c: 1.16, v: 0, closed: true },
      { ts: DAY3, o: 1.162, h: 1.162, l: 1.162, c: 1.162, v: 0, closed: true },
    ]);
  });

  it("history loc ve [from, to]", async () => {
    const fetchImpl = async () =>
      jsonResponse(200, {
        base: "EUR",
        rates: {
          "2026-11-27": { USD: 1.158 },
          "2026-11-28": { USD: 1.16 },
          "2026-11-29": { USD: 1.162 },
        },
      });
    const p = makeProvider({ fetchImpl });
    const candles = await p.history("EURUSD", "1day", DAY2, DAY2);
    expect(candles).toEqual([{ ts: DAY2, o: 1.16, h: 1.16, l: 1.16, c: 1.16, v: 0, closed: true }]);
  });

  it("subscribe: poll ngay, emit connected sau poll dau, tick last=ty gia", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      calls += 1;
      urls.push(url);
      if (url.includes("/rate/EUR/USD")) {
        return jsonResponse(200, { base: "EUR", date: "2026-11-28", quote: "USD", rate: 1.16 });
      }
      return jsonResponse(200, { base: "GBP", date: "2026-11-28", quote: "USD", rate: 1.31 });
    };
    const p = makeProvider({ fetchImpl, pollIntervalMs: 86_400_000 });
    const ticks: Array<{ symbol: string; last: number }> = [];
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    const off = p.subscribe(["EURUSD", "GBPUSD"], (t) => ticks.push(t));
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(2);
    expect(urls).toContain("https://api.frankfurter.dev/v2/rate/EUR/USD");
    expect(urls).toContain("https://api.frankfurter.dev/v2/rate/GBP/USD");
    expect(states).toContain("connected");
    expect(ticks).toEqual([
      { symbol: "EURUSD", ts: expect.any(Number) as number, last: 1.16 },
      { symbol: "GBPUSD", ts: expect.any(Number) as number, last: 1.31 },
    ]);
    await vi.advanceTimersByTimeAsync(86_400_000);
    expect(calls).toBe(4);
    off();
    await vi.advanceTimersByTimeAsync(86_400_000);
    expect(calls).toBe(4); // dung poll sau unsubscribe
  });

  it("subscribe: poll loi -> reconnecting, poll sau khoi phuc thi co tick", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      if (calls === 1) return jsonResponse(404, {});
      return jsonResponse(200, { base: "EUR", date: "2026-11-28", quote: "USD", rate: 1.16 });
    };
    const p = makeProvider({ fetchImpl, pollIntervalMs: 86_400_000 });
    const ticks: Array<{ symbol: string; last: number }> = [];
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    const off = p.subscribe(["EURUSD"], (t) => ticks.push(t));
    await vi.advanceTimersByTimeAsync(0);
    expect(states).toContain("reconnecting");
    expect(states).not.toContain("connected");
    await vi.advanceTimersByTimeAsync(86_400_000);
    expect(states).toContain("connected");
    expect(ticks).toEqual([{ symbol: "EURUSD", ts: expect.any(Number) as number, last: 1.16 }]);
    off();
  });
});

describe("FrankfurterProvider — history HTF (V11-1b §2.2: chi D1)", () => {
  it("H1/H4/1m -> throw loi ro (khong bia nen gio/tuan tu nen ngay)", async () => {
    const p = makeProvider({ fetchImpl: async () => jsonResponse(200, { rates: {} }) });
    await expect(p.history("EURUSD", "1h", DAY1, DAY3)).rejects.toThrow(/Chi ho tro nen ngay/);
    await expect(p.history("EURUSD", "4h", DAY1, DAY3)).rejects.toThrow(/Chi ho tro nen ngay/);
    await expect(p.history("EURUSD", "1m", DAY1, DAY3)).rejects.toThrow(/Chi ho tro nen ngay/);
  });

  it("D1 tra dung nen ngay (doi chieu voi test cu da doi '1m' -> '1day')", async () => {
    const fetchImpl = async () =>
      jsonResponse(200, {
        base: "EUR",
        rates: { "2026-11-27": { USD: 1.158 }, "2026-11-28": { USD: 1.16 } },
      });
    const p = makeProvider({ fetchImpl });
    const candles = await p.history("EURUSD", "1day", DAY1, DAY2);
    expect(candles).toEqual([
      { ts: DAY1, o: 1.158, h: 1.158, l: 1.158, c: 1.158, v: 0, closed: true },
      { ts: DAY2, o: 1.16, h: 1.16, l: 1.16, c: 1.16, v: 0, closed: true },
    ]);
  });
});
