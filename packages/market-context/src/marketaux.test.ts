import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import type { ApiKeyStore } from "@goldpulse/providers";
import { MarketAuxNewsSource } from "./marketaux.js";

const FIXTURE_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "fixtures",
  "market-context",
);

function loadFixture(name: string): unknown {
  return JSON.parse(readFileSync(join(FIXTURE_DIR, name), "utf-8")) as unknown;
}

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
  } as unknown as Response;
}

function mockFetch(
  body: unknown,
  status = 200,
): {
  fetchImpl: typeof fetch;
  urls: string[];
} {
  const urls: string[] = [];
  const fetchImpl = (async (url: string | URL | Request) => {
    urls.push(String(url));
    return jsonResponse(status, body);
  }) as unknown as typeof fetch;
  return { fetchImpl, urls };
}

const keyStore: ApiKeyStore = {
  getKey: async () => "test-token-123",
};

describe("MarketAuxNewsSource", () => {
  it("parse fixture: sentiment theo entity, symbols map nguoc, sap moi nhat truoc", async () => {
    const { fetchImpl, urls } = mockFetch(loadFixture("marketaux-news.json"));
    const src = new MarketAuxNewsSource({ apiKeyStore: keyStore, fetchImpl });
    const items = await src.fetchNews({ symbols: ["XAUUSD", "BTCUSDT"] });

    expect(items).toHaveLength(3);
    expect(items[0]?.title).toBe("Gold hits record high as Fed signals rate cuts");
    expect(items[0]?.symbols.sort()).toEqual(["BTCUSDT", "XAUUSD"]);
    expect(items[0]?.entities).toEqual(["GOLD", "BTC"]);
    // GOLD match_score 0.98 > BTC 0.4 nen sentiment lay cua GOLD.
    expect(items[0]?.sentiment).toBeCloseTo(0.65, 10);
    expect(items[0]?.publishedAt).toBe(Date.parse("2026-11-28T14:30:00.000Z"));
    expect(items[1]?.symbols).toEqual(["BTCUSDT"]);
    expect(items[1]?.sentiment).toBeCloseTo(0.2, 10);
    // Bai khong co entity van tra ve, symbols rong.
    expect(items[2]?.symbols).toEqual([]);
    expect(items[2]?.entities).toEqual([]);

    // URL: symbols = entity query GOLD,XAU,BTC; filter_entities; limit mac dinh 3.
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("api.marketaux.com/v1/news/all?");
    expect(urls[0]).toContain("symbols=GOLD%2CXAU%2CBTC");
    expect(urls[0]).toContain("filter_entities=true");
    expect(urls[0]).toContain("language=en");
    expect(urls[0]).toContain("limit=3");
  });

  it("truyen from/to/limit thanh published_after/before + limit", async () => {
    const { fetchImpl, urls } = mockFetch({ data: [] });
    const src = new MarketAuxNewsSource({ apiKeyStore: keyStore, fetchImpl });
    await src.fetchNews({
      symbols: ["XAUUSD"],
      from: Date.parse("2026-11-27T00:00:00.000Z"),
      to: Date.parse("2026-11-28T00:00:00.000Z"),
      limit: 1,
    });
    expect(urls[0]).toContain("published_after=2026-11-27T00%3A00%3A00.000Z");
    expect(urls[0]).toContain("published_before=2026-11-28T00%3A00%3A00.000Z");
    expect(urls[0]).toContain("limit=1");
  });

  it("thieu token -> loi ro rang, khong goi mang", async () => {
    const { fetchImpl, urls } = mockFetch({ data: [] });
    const src = new MarketAuxNewsSource({ fetchImpl });
    await expect(src.fetchNews({ symbols: ["XAUUSD"] })).rejects.toThrow(
      /Chua cau hinh API token MarketAux/,
    );
    expect(urls).toHaveLength(0);
  });

  it("token null tu store -> loi thieu token", async () => {
    const emptyStore: ApiKeyStore = { getKey: async () => null };
    const { fetchImpl } = mockFetch({ data: [] });
    const src = new MarketAuxNewsSource({ apiKeyStore: emptyStore, fetchImpl });
    await expect(src.fetchNews({ symbols: ["XAUUSD"] })).rejects.toThrow(
      /Chua cau hinh API token MarketAux/,
    );
  });

  it("HTTP 401 -> throw HttpError (khong retry, khong lo token)", async () => {
    const { fetchImpl, urls } = mockFetch({ message: "unauthorized" }, 401);
    const src = new MarketAuxNewsSource({ apiKeyStore: keyStore, fetchImpl });
    const err = await src.fetchNews({ symbols: ["XAUUSD"] }).catch((e: unknown) => e);
    // P1b (D-55): fetchJson giu message that tu body loi thay cho chuoi
    // chung chung — status van 401, khong retry, khong lo token.
    expect(err).toMatchObject({ name: "HttpError", status: 401 });
    expect((err as Error).message).toBe("unauthorized");
    expect((err as Error).message).not.toContain("test-token-123");
    expect(urls).toHaveLength(1);
  });

  it("dong loi bi bo qua thay vi crash; data khong phai mang -> []", async () => {
    const bad = { data: [{ title: 123 }, null, "x", { url: "https://example.com" }] };
    const { fetchImpl } = mockFetch(bad);
    const src = new MarketAuxNewsSource({ apiKeyStore: keyStore, fetchImpl });
    await expect(src.fetchNews({ symbols: ["XAUUSD"] })).resolves.toEqual([]);

    const { fetchImpl: fetchImpl2 } = mockFetch({ data: "not-an-array" });
    const src2 = new MarketAuxNewsSource({ apiKeyStore: keyStore, fetchImpl: fetchImpl2 });
    await expect(src2.fetchNews({ symbols: ["XAUUSD"] })).resolves.toEqual([]);
  });

  it("entityMap tuy chinh ghi de duoc", async () => {
    const { fetchImpl, urls } = mockFetch({ data: [] });
    const src = new MarketAuxNewsSource({
      apiKeyStore: keyStore,
      fetchImpl,
      entityMap: { XAUUSD: ["XAUUSD"] },
    });
    await src.fetchNews({ symbols: ["XAUUSD"] });
    expect(urls[0]).toContain("symbols=XAUUSD");
  });

  it("khong goi fetch khi query khong co symbol nao", async () => {
    const { fetchImpl, urls } = mockFetch({ data: [] });
    const src = new MarketAuxNewsSource({ apiKeyStore: keyStore, fetchImpl });
    await expect(src.fetchNews({ symbols: [] })).resolves.toEqual([]);
    expect(urls).toHaveLength(0);
  });

  it("vi.fn van dem duoc so lan goi (kha nang mock chuan)", async () => {
    const spy = vi.fn(async () => jsonResponse(200, { data: [] }));
    const src = new MarketAuxNewsSource({
      apiKeyStore: keyStore,
      fetchImpl: spy as unknown as typeof fetch,
    });
    await src.fetchNews({ symbols: ["XAUUSD"] });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
