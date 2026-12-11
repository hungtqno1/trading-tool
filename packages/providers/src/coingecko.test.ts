import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoinGeckoProvider } from "./coingecko.js";
import type { ApiKeyStore } from "./base.js";

function jsonResponse(status: number, body: unknown, retryAfter?: string): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name === "Retry-After" ? (retryAfter ?? null) : null) },
    json: async () => body,
  } as unknown as Response;
}

const TEST_KEY = "test-cg-demo-key";
const keyStore: ApiKeyStore = { getKey: async () => TEST_KEY };

function makeProvider(
  opts: {
    store?: ApiKeyStore | null;
    fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
    pollIntervalMs?: number;
  } = {},
): CoinGeckoProvider {
  return new CoinGeckoProvider({
    apiKeyStore: opts.store === undefined ? keyStore : (opts.store ?? undefined),
    fetchImpl: (opts.fetchImpl ?? (async () => jsonResponse(200, {}))) as unknown as typeof fetch,
    pollIntervalMs: opts.pollIntervalMs ?? 60_000,
  });
}

describe("CoinGeckoProvider", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("symbols() mac dinh chua BTCUSDT, ETHUSDT", async () => {
    const p = makeProvider();
    expect(await p.symbols()).toEqual(["BTCUSDT", "ETHUSDT"]);
  });

  it("constructor throw khi base khong phai https hoac pollIntervalMs <= 0", () => {
    expect(() => new CoinGeckoProvider({ restBase: "http://x.test" })).toThrow();
    expect(() => new CoinGeckoProvider({ pollIntervalMs: 0 })).toThrow();
  });

  it("connect qua /ping thanh cong, khong emit connected truoc khi poll co gia", async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return jsonResponse(200, { gecko_says: "(V3) To the Moon!" });
    };
    const p = makeProvider({ fetchImpl });
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    await p.connect();
    expect(urls).toEqual(["https://api.coingecko.com/api/v3/ping"]);
    expect(states).not.toContain("connected");
  });

  it("connect that bai (404, khong retry) -> down + throw", async () => {
    const p = makeProvider({ fetchImpl: async () => jsonResponse(404, {}) });
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    await expect(p.connect()).rejects.toMatchObject({ name: "HttpError", status: 404 });
    expect(states).toContain("down");
  });

  it("co key Demo thi gui header x-cg-demo-api-key; khong key thi chay keyless", async () => {
    const seen: Array<Record<string, string> | undefined> = [];
    const fetchImpl = async (_url: string, init?: RequestInit) => {
      seen.push(init?.headers as Record<string, string> | undefined);
      return jsonResponse(200, { gecko_says: "ok" });
    };
    await makeProvider({ fetchImpl }).connect();
    expect(seen[0]?.["x-cg-demo-api-key"]).toBe(TEST_KEY);

    seen.length = 0;
    await makeProvider({ store: null, fetchImpl }).connect();
    expect(seen[0]?.["x-cg-demo-api-key"]).toBeUndefined();
  });

  it("serverTime lay last_updated_at (giay -> ms) cua symbol dau tien", async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return jsonResponse(200, { bitcoin: { usd: 67000, last_updated_at: 1_700_000_000 } });
    };
    const p = makeProvider({ fetchImpl });
    await expect(p.serverTime()).resolves.toBe(1_700_000_000_000);
    expect(urls[0]).toContain("/simple/price?ids=bitcoin");
    expect(urls[0]).toContain("include_last_updated_at=true");
  });

  it("history: bucket diem gia market_chart/range thanh nen M1, v = total_volumes diem cuoi bucket (24h, khong cong don)", async () => {
    // B0 phai la moc phut (chia het cho 60_000) de bucket floor dung moc mo nen.
    const B0 = 1_700_000_040_000;
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return jsonResponse(200, {
        prices: [
          [B0 + 10_000, 67000],
          [B0 + 50_000, 67100],
          [B0 + 70_000, 67200],
          [B0 + 130_000, 67050],
        ],
        total_volumes: [
          [B0 + 10_000, 1.5],
          [B0 + 50_000, 2.5],
          [B0 + 70_000, 3],
          [B0 + 130_000, 0.5],
        ],
      });
    };
    const p = makeProvider({ fetchImpl });
    const candles = await p.history("BTCUSDT", "1m", B0, B0 + 180_000);
    expect(urls[0]).toBe(
      "https://api.coingecko.com/api/v3/coins/bitcoin/market_chart/range" +
        `?vs_currency=usd&from=${Math.floor(B0 / 1000)}&to=${Math.floor((B0 + 180_000) / 1000)}`,
    );
    expect(candles).toEqual([
      { ts: B0, o: 67000, h: 67100, l: 67000, c: 67100, v: 2.5, closed: true },
      { ts: B0 + 60_000, o: 67200, h: 67200, l: 67200, c: 67200, v: 3, closed: true },
      { ts: B0 + 120_000, o: 67050, h: 67050, l: 67050, c: 67050, v: 0.5, closed: true },
    ]);
  });

  it("subscribe: poll ngay + moi 60s, emit connected sau poll dau, tick dung gia + ts", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return jsonResponse(200, {
        bitcoin: { usd: 67000.5, usd_24h_change: 1.2, last_updated_at: 1_700_000_000 },
        ethereum: { usd: 3500.25, usd_24h_change: 0.5, last_updated_at: 1_700_000_000 },
      });
    };
    const p = makeProvider({ fetchImpl });
    const ticks: Array<{ symbol: string; ts: number; last: number }> = [];
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    const off = p.subscribe(["BTCUSDT", "ETHUSDT"], (t) => ticks.push(t));
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);
    expect(states).toContain("connected");
    expect(ticks).toEqual([
      { symbol: "BTCUSDT", ts: 1_700_000_000_000, last: 67000.5 },
      { symbol: "ETHUSDT", ts: 1_700_000_000_000, last: 3500.25 },
    ]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toBe(2);
    expect(ticks).toHaveLength(4);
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
      return jsonResponse(200, {
        bitcoin: { usd: 67000, last_updated_at: 1_700_000_000 },
      });
    };
    const p = makeProvider({ fetchImpl });
    const ticks: Array<{ symbol: string; ts: number; last: number }> = [];
    const states: string[] = [];
    p.status$.subscribe((s) => states.push(s));
    const off = p.subscribe(["BTCUSDT"], (t) => ticks.push(t));
    await vi.advanceTimersByTimeAsync(0);
    expect(states).toContain("reconnecting");
    expect(states).not.toContain("connected");
    expect(ticks).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(states).toContain("connected");
    expect(ticks).toEqual([{ symbol: "BTCUSDT", ts: 1_700_000_000_000, last: 67000 }]);
    off();
  });
});

describe("CoinGeckoProvider — history HTF (V11-1b §2.2: bucket theo khung, 1 call/range)", () => {
  it("1h: 4 diem gia 10 phut -> 2 nen gio, OHLC + v diem cuoi bucket dung", async () => {
    // B0h la moc gio (chia het cho 3_600_000) de bucket floor dung moc mo nen.
    const B0h = Math.floor(1_700_000_040_000 / 3_600_000) * 3_600_000;
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return jsonResponse(200, {
        prices: [
          [B0h + 600_000, 67000],
          [B0h + 3_000_000, 67100],
          [B0h + 4_200_000, 67200],
          [B0h + 6_600_000, 67050],
        ],
        total_volumes: [
          [B0h + 600_000, 1.5],
          [B0h + 3_000_000, 2.5],
          [B0h + 4_200_000, 3],
          [B0h + 6_600_000, 0.5],
        ],
      });
    };
    const p = makeProvider({ fetchImpl });
    const h1 = await p.history("BTCUSDT", "1h", B0h, B0h + 8_400_000);
    expect(urls).toHaveLength(1);
    expect(h1).toEqual([
      { ts: B0h, o: 67000, h: 67100, l: 67000, c: 67100, v: 2.5, closed: true },
      { ts: B0h + 3_600_000, o: 67200, h: 67200, l: 67050, c: 67050, v: 0.5, closed: true },
    ]);
    // 4h: tat ca vao 1 bucket; van chi 1 call. Bucket 4h bat dau truoc B0h
    // (floor theo UTC) nen phai goi voi from = dau bucket, neu khong loc
    // [from, to] se loai nen (dung hanh vi loc khoang cua moi provider).
    const B4h = Math.floor(B0h / 14_400_000) * 14_400_000;
    urls.length = 0;
    const h4 = await p.history("BTCUSDT", "4h", B4h, B0h + 8_400_000);
    expect(urls).toHaveLength(1);
    expect(h4).toEqual([{ ts: B4h, o: 67000, h: 67200, l: 67000, c: 67050, v: 0.5, closed: true }]);
  });

  it("fetchSpot (lat 2): 1 request cho BTC+ETH, lay usd_24h_change, header Demo key", async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      return jsonResponse(200, {
        bitcoin: { usd: 97000, usd_24h_change: 1.25, last_updated_at: 1_700_000_000 },
        ethereum: { usd: 3400, last_updated_at: 1_700_000_000 },
      });
    };
    const p = makeProvider({ fetchImpl });
    const out = await p.fetchSpot(["BTCUSDT", "ETHUSDT"]);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toContain("/simple/price?ids=bitcoin%2Cethereum");
    expect(seen[0]?.url).toContain("include_24hr_change=true");
    expect((seen[0]?.init?.headers as Record<string, string>)["x-cg-demo-api-key"]).toBe(TEST_KEY);
    expect(out["BTCUSDT"]).toEqual({ price: 97000, ts: 1_700_000_000_000, change24hPct: 1.25 });
    // API khong tra usd_24h_change -> null, khong bia so.
    expect(out["ETHUSDT"]?.change24hPct).toBeNull();
  });

  it("fetchSpot keyless: khong header key, van chay; 429 khong retry", async () => {
    const seen: { init?: RequestInit }[] = [];
    let status = 200;
    const fetchImpl = async (_url: string, init?: RequestInit) => {
      seen.push({ init });
      return status === 200
        ? jsonResponse(200, { bitcoin: { usd: 97000, usd_24h_change: -0.5, last_updated_at: 1 } })
        : jsonResponse(429, {}, "60");
    };
    const p = makeProvider({ store: null, fetchImpl });
    const out = await p.fetchSpot(["BTCUSDT"]);
    expect(out["BTCUSDT"]?.price).toBe(97000);
    expect(seen[0]?.init?.headers).toEqual({});
    status = 429;
    await expect(p.fetchSpot(["BTCUSDT"])).rejects.toMatchObject({
      name: "HttpError",
      status: 429,
    });
    expect(seen).toHaveLength(2);
  });
});
