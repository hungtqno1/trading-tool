/**
 * SRC-MAP lat 2 (R3 §3.3 + §3.4 + §6) — noi day bang mock fetch qua
 * adapter that (khong mang that, key gia): dung URL/header, ngan
 * sach request (goldApi <=60/gio ke ca vang+bac cung mo, CoinGecko
 * 12/gio), gate demo/dong/khong mo/thieu key, canh bao lech nguon
 * >0,15% qua 2 poll lien tiep (edge-trigger), suy giam loi/429.
 */
import { describe, expect, it } from "vitest";
import { containsForbiddenAiWording } from "@goldpulse/decision";
import { GoldApiProvider } from "@goldpulse/providers/src/goldapi.js";
import { CoinGeckoProvider } from "@goldpulse/providers/src/coingecko.js";
import {
  SpotCheckService,
  formatSpotDivergenceAlert,
  type SpotSymbolContext,
} from "./spot-check-service.js";

const T0 = Date.UTC(2026, 11, 11, 8, 0, 0);
const GOLD_KEY = "test-goldapi-key";

interface Harness {
  service: SpotCheckService;
  urls: string[];
  notices: string[];
  tickAt: (ms: number) => Promise<void>;
  setWanted: (symbols: string[]) => void;
  setContext: (symbol: string, ctx: Partial<SpotSymbolContext>) => void;
  setMetalPrice: (symbol: string, price: number) => void;
  setCryptoPrice: (symbol: string, price: number, change24hPct?: number) => void;
  setStatus: (status: number) => void;
  setHasGoldKey: (has: boolean) => void;
}

function harness(opts: { lang?: "vi" | "en"; hasGoldKey?: boolean } = {}): Harness {
  const urls: string[] = [];
  const notices: string[] = [];
  let now = T0;
  let status = 200;
  let hasGoldKey = opts.hasGoldKey ?? true;
  let wanted: string[] = ["XAUUSD"];
  const contexts = new Map<string, SpotSymbolContext>([
    ["XAUUSD", { live: true, marketOpen: true, mainPrice: 3788.7 }],
    ["XAGUSD", { live: true, marketOpen: true, mainPrice: 31.2 }],
    ["BTCUSDT", { live: true, marketOpen: true, mainPrice: 97000 }],
    ["ETHUSDT", { live: true, marketOpen: true, mainPrice: 3400 }],
  ]);
  const metalPrices = new Map<string, number>([
    ["XAU", 3788.5],
    ["XAG", 31.21],
  ]);
  const cryptoPrices = new Map<string, { price: number; change24hPct: number }>([
    ["bitcoin", { price: 96950, change24hPct: 1.25 }],
    ["ethereum", { price: 3398, change24hPct: -0.5 }],
  ]);

  const fetchImpl = (async (url: string | URL | Request) => {
    const u = String(url);
    urls.push(u);
    const ok = status >= 200 && status < 300;
    let body: unknown = {};
    if (ok && u.includes("goldapi.dev")) {
      const metal = u.includes("/XAG/") ? "XAG" : "XAU";
      body = { price: metalPrices.get(metal), timestamp: Math.floor(now / 1000) };
    } else if (ok && u.includes("coingecko")) {
      const ids = new URL(u).searchParams.get("ids")?.split(",") ?? [];
      body = Object.fromEntries(
        ids.map((id) => {
          const entry = cryptoPrices.get(id);
          return [
            id,
            {
              usd: entry?.price,
              usd_24h_change: entry?.change24hPct,
              last_updated_at: Math.floor(now / 1000),
            },
          ];
        }),
      );
    }
    return {
      ok,
      status,
      headers: { get: () => null },
      json: async () => body,
    };
  }) as unknown as typeof fetch;

  const apiKeyStore = {
    getKey: async (providerId: string) =>
      providerId === "goldapi" && hasGoldKey ? GOLD_KEY : null,
  };

  const service = new SpotCheckService({
    fetchMetalSpot: (symbol) => new GoldApiProvider({ apiKeyStore, fetchImpl }).fetchSpot(symbol),
    fetchCryptoSpot: (symbols) =>
      new CoinGeckoProvider({ apiKeyStore, fetchImpl }).fetchSpot(symbols),
    hasGoldApiKey: async () => hasGoldKey,
    wantedSymbols: () => wanted,
    context: (symbol) =>
      contexts.get(symbol) ?? { live: false, marketOpen: false, mainPrice: null },
    language: () => opts.lang ?? "vi",
    notify: (text) => notices.push(text),
    now: () => now,
  });

  return {
    service,
    urls,
    notices,
    tickAt: async (ms) => {
      now = ms;
      await service.tick();
    },
    setWanted: (symbols) => {
      wanted = symbols;
    },
    setContext: (symbol, ctx) => {
      const prev = contexts.get(symbol) ?? { live: true, marketOpen: true, mainPrice: null };
      contexts.set(symbol, { ...prev, ...ctx });
    },
    setMetalPrice: (symbol, price) => {
      metalPrices.set(symbol === "XAGUSD" ? "XAG" : "XAU", price);
    },
    setCryptoPrice: (symbol, price, change24hPct = 0) => {
      cryptoPrices.set(symbol === "ETHUSDT" ? "ethereum" : "bitcoin", { price, change24hPct });
    },
    setStatus: (s) => {
      status = s;
    },
    setHasGoldKey: (has) => {
      hasGoldKey = has;
    },
  };
}

const metalUrls = (h: Harness): string[] => h.urls.filter((u) => u.includes("goldapi.dev"));
const cryptoUrls = (h: Harness): string[] => h.urls.filter((u) => u.includes("coingecko"));

describe("SpotCheckService — goldApi doi chieu vang (R3 §3.3)", () => {
  it("poll dung URL, tinh lech co dau + % so voi Twelve Data", async () => {
    const h = harness();
    await h.tickAt(T0);
    expect(metalUrls(h)).toEqual(["https://goldapi.dev/api/v1/price/XAU/USD"]);
    const check = h.service.current("XAUUSD");
    expect(check?.spotSource).toBe("goldApi.dev");
    expect(check?.mainSource).toBe("Twelve Data");
    expect(check?.spotPrice).toBe(3788.5);
    expect(check?.mainPrice).toBe(3788.7);
    expect(check?.diff).toBeCloseTo(-0.2, 10);
    expect(check?.diffPct).toBeCloseTo((-0.2 / 3788.7) * 100, 10);
    expect(check?.polledAtMs).toBe(T0);
    expect(h.notices).toEqual([]);
  });

  it("ngan sach: tick moi giay van chi 1 request/60s; 60 request/gio", async () => {
    const h = harness();
    for (let sec = 0; sec < 3600; sec += 10) {
      await h.tickAt(T0 + sec * 1000);
    }
    expect(metalUrls(h)).toHaveLength(60);
  });

  it("vang + bac cung mo: luan phien, tong van 60 request/gio", async () => {
    const h = harness();
    h.setWanted(["XAUUSD", "XAGUSD"]);
    for (let min = 0; min < 60; min += 1) {
      await h.tickAt(T0 + min * 60_000);
    }
    expect(metalUrls(h)).toHaveLength(60);
    expect(metalUrls(h).filter((u) => u.includes("/XAU/"))).toHaveLength(30);
    expect(metalUrls(h).filter((u) => u.includes("/XAG/"))).toHaveLength(30);
    expect(h.service.current("XAUUSD")).not.toBeNull();
    expect(h.service.current("XAGUSD")).not.toBeNull();
  });

  it("bac khong co gia chinh (nguon chet) -> chi poll vang, khong dong bac", async () => {
    const h = harness();
    h.setWanted(["XAUUSD", "XAGUSD"]);
    h.setContext("XAGUSD", { mainPrice: null });
    await h.tickAt(T0);
    await h.tickAt(T0 + 60_000);
    expect(metalUrls(h)).toHaveLength(2);
    expect(metalUrls(h).every((u) => u.includes("/XAU/"))).toBe(true);
    expect(h.service.current("XAGUSD")).toBeNull();
  });

  it("gate: demo / thi truong dong / symbol khong mo / thieu key -> 0 request", async () => {
    const demo = harness();
    demo.setContext("XAUUSD", { live: false });
    await demo.tickAt(T0);
    expect(metalUrls(demo)).toHaveLength(0);
    expect(demo.service.current("XAUUSD")).toBeNull();

    const closed = harness();
    closed.setContext("XAUUSD", { marketOpen: false });
    await closed.tickAt(T0);
    expect(metalUrls(closed)).toHaveLength(0);

    const notWanted = harness();
    notWanted.setWanted(["BTCUSDT"]);
    await notWanted.tickAt(T0);
    expect(metalUrls(notWanted)).toHaveLength(0);

    const noKey = harness({ hasGoldKey: false });
    await noKey.tickAt(T0);
    expect(metalUrls(noKey)).toHaveLength(0);
    expect(noKey.service.current("XAUUSD")).toBeNull();
  });

  it("mat key giua chung -> an dong ngay; co key lai -> poll som", async () => {
    const h = harness();
    await h.tickAt(T0);
    expect(h.service.current("XAUUSD")).not.toBeNull();
    h.setHasGoldKey(false);
    await h.service.onCredentialChanged();
    expect(h.service.current("XAUUSD")).toBeNull();
    h.setHasGoldKey(true);
    await h.service.onCredentialChanged();
    await h.tickAt(T0 + 5_000);
    expect(h.service.current("XAUUSD")).not.toBeNull();
    expect(metalUrls(h)).toHaveLength(2);
  });

  it("dong symbol / thi truong dong sau khi co ket qua -> an dong", async () => {
    const h = harness();
    await h.tickAt(T0);
    expect(h.service.current("XAUUSD")).not.toBeNull();
    h.setContext("XAUUSD", { marketOpen: false });
    await h.tickAt(T0 + 1_000);
    expect(h.service.current("XAUUSD")).toBeNull();
  });
});

describe("SpotCheckService — canh bao lech nguon (R3 §3.3)", () => {
  it("lech >0,15% qua 2 poll lien tiep moi canh bao; edge-trigger khong spam; het lech thi reset", async () => {
    const h = harness();
    h.setMetalPrice("XAUUSD", 3782.1); // lech -0,174% so voi 3788,7
    await h.tickAt(T0);
    expect(h.notices).toEqual([]);
    await h.tickAt(T0 + 60_000);
    expect(h.notices).toHaveLength(1);
    expect(h.notices[0]).toContain(
      "XAUUSD: Giá hai nguồn lệch nhau (Twelve Data 3.788,7 / goldApi.dev 3.782,1) — kiểm tra kết nối trước khi vào lệnh.",
    );
    expect(containsForbiddenAiWording(h.notices)).toBe(false);
    // Van lech o poll tiep theo: khong canh bao lai.
    await h.tickAt(T0 + 120_000);
    expect(h.notices).toHaveLength(1);
    // Het lech -> reset; lech lai 2 poll -> canh bao dot moi.
    h.setMetalPrice("XAUUSD", 3788.5);
    await h.tickAt(T0 + 180_000);
    h.setMetalPrice("XAUUSD", 3782.1);
    await h.tickAt(T0 + 240_000);
    expect(h.notices).toHaveLength(1);
    await h.tickAt(T0 + 300_000);
    expect(h.notices).toHaveLength(2);
  });

  it("lech 1 poll roi het -> khong canh bao; lech duoi nguong -> khong canh bao", async () => {
    const h = harness();
    h.setMetalPrice("XAUUSD", 3782.1);
    await h.tickAt(T0);
    h.setMetalPrice("XAUUSD", 3788.5);
    await h.tickAt(T0 + 60_000);
    h.setMetalPrice("XAUUSD", 3782.1);
    await h.tickAt(T0 + 120_000);
    expect(h.notices).toEqual([]);

    const under = harness();
    under.setMetalPrice("XAUUSD", 3784.0); // lech -0,124% < 0,15%
    await under.tickAt(T0);
    await under.tickAt(T0 + 60_000);
    await under.tickAt(T0 + 120_000);
    expect(under.notices).toEqual([]);
  });

  it("chu canh bao EN dung mau, khong tu cam", async () => {
    const h = harness({ lang: "en" });
    h.setMetalPrice("XAUUSD", 3782.1);
    await h.tickAt(T0);
    await h.tickAt(T0 + 60_000);
    expect(h.notices).toHaveLength(1);
    expect(h.notices[0]).toContain(
      "XAUUSD: Prices from the two sources diverge (Twelve Data 3,788.7 / goldApi.dev 3,782.1) — check your connection before placing an order.",
    );
    expect(containsForbiddenAiWording(h.notices)).toBe(false);
    const check = h.service.current("XAUUSD");
    expect(check).not.toBeNull();
    if (check !== null) {
      expect(containsForbiddenAiWording([formatSpotDivergenceAlert(check, "vi")])).toBe(false);
      expect(containsForbiddenAiWording([formatSpotDivergenceAlert(check, "en")])).toBe(false);
    }
  });
});

describe("SpotCheckService — CoinGecko doi chieu coin (R3 §3.4)", () => {
  it("1 request cho BTC+ETH, lech % so voi Binance + thay doi 24 gio", async () => {
    const h = harness();
    h.setWanted(["BTCUSDT", "ETHUSDT"]);
    await h.tickAt(T0);
    expect(cryptoUrls(h)).toHaveLength(1);
    expect(cryptoUrls(h)[0]).toContain("ids=bitcoin%2Cethereum");
    const btc = h.service.current("BTCUSDT");
    expect(btc?.spotSource).toBe("CoinGecko");
    expect(btc?.mainSource).toBe("Binance");
    expect(btc?.diff).toBe(-50);
    expect(btc?.change24hPct).toBe(1.25);
    expect(h.service.current("ETHUSDT")?.change24hPct).toBe(-0.5);
    expect(h.notices).toEqual([]);
  });

  it("ngan sach: poll 5 phut = 12 request/gio; demo thi khong poll", async () => {
    const h = harness();
    h.setWanted(["BTCUSDT", "ETHUSDT"]);
    for (let min = 0; min < 60; min += 1) {
      await h.tickAt(T0 + min * 60_000);
    }
    expect(cryptoUrls(h)).toHaveLength(12);

    const demo = harness();
    demo.setWanted(["BTCUSDT"]);
    demo.setContext("BTCUSDT", { live: false });
    await demo.tickAt(T0);
    expect(cryptoUrls(demo)).toHaveLength(0);
    expect(demo.service.current("BTCUSDT")).toBeNull();
  });

  it("lech coin >0,15% qua 2 poll (10 phut) -> canh bao Binance/CoinGecko", async () => {
    const h = harness();
    h.setWanted(["BTCUSDT"]);
    h.setCryptoPrice("BTCUSDT", 96800, 0.5); // lech -0,206% so voi 97000
    await h.tickAt(T0);
    expect(h.notices).toEqual([]);
    await h.tickAt(T0 + 5 * 60_000);
    expect(h.notices).toHaveLength(1);
    expect(h.notices[0]).toContain("BTCUSDT: Giá hai nguồn lệch nhau (Binance");
    expect(h.notices[0]).toContain("/ CoinGecko");
    expect(containsForbiddenAiWording(h.notices)).toBe(false);
  });
});

describe("SpotCheckService — suy giam D-SRC-03", () => {
  it("429: an dong, dung 1 attempt/ky (khong retry), ky sau thu lai va hoi phuc", async () => {
    const h = harness();
    await h.tickAt(T0);
    expect(h.service.current("XAUUSD")).not.toBeNull();
    h.setStatus(429);
    await h.tickAt(T0 + 60_000);
    expect(h.service.current("XAUUSD")).toBeNull();
    expect(h.notices).toEqual([]);
    expect(metalUrls(h)).toHaveLength(2);
    // Trong ky: khong thu lai som hon 60s.
    await h.tickAt(T0 + 90_000);
    expect(metalUrls(h)).toHaveLength(2);
    h.setStatus(200);
    await h.tickAt(T0 + 120_000);
    expect(h.service.current("XAUUSD")).not.toBeNull();
    expect(metalUrls(h)).toHaveLength(3);
  });

  it("loi 500 crypto: an dong coin, khong canh bao, khong throw", async () => {
    const h = harness();
    h.setWanted(["BTCUSDT", "ETHUSDT"]);
    await h.tickAt(T0);
    expect(h.service.current("BTCUSDT")).not.toBeNull();
    h.setStatus(500);
    await h.tickAt(T0 + 5 * 60_000);
    expect(h.service.current("BTCUSDT")).toBeNull();
    expect(h.service.current("ETHUSDT")).toBeNull();
    expect(h.notices).toEqual([]);
    expect(cryptoUrls(h)).toHaveLength(2);
  });
});
