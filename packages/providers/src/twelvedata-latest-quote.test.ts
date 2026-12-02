import { describe, expect, it } from "vitest";
import { TwelveDataProvider } from "./twelvedata.js";
import type { ApiKeyStore } from "./base.js";

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (_name: string) => null },
    json: async () => body,
  } as unknown as Response;
}

const TEST_KEY = "test-key";
const keyStore: ApiKeyStore = { getKey: async () => TEST_KEY };
const emptyStore: ApiKeyStore = { getKey: async () => null };

function makeProvider(
  fetchImpl: (url: string) => Promise<Response>,
  store: ApiKeyStore = keyStore,
): TwelveDataProvider {
  return new TwelveDataProvider({
    apiKeyStore: store,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    webSocketFactory: (() => {
      throw new Error("WS khong dung o test nay");
    }) as unknown as (url: string) => WebSocket,
  });
}

/**
 * V11-3 §1 (D-33): TwelveDataProvider.latestQuote() qua /quote.
 * Ten truong chua xac minh live (O-V11-3-1) — test theo tai lieu +
 * interface QuoteResponse (close/datetime/timestamp); xac minh live
 * o M7 sau merge.
 */
describe("TwelveDataProvider.latestQuote — V11-3 §1 (D-33)", () => {
  it("close (chuoi) -> last; timestamp (giay) -> ts ms; khong bid/ask", async () => {
    let seenUrl = "";
    const p = makeProvider(async (url) => {
      seenUrl = url;
      return jsonResponse(200, {
        symbol: "XAG/USD",
        close: "3725.10",
        timestamp: 1730000000,
        datetime: "2026-12-02 10:00:00",
      });
    });
    const tick = await p.latestQuote("XAGUSD");
    expect(seenUrl).toContain("/quote?symbol=XAG%2FUSD");
    expect(seenUrl).toContain("interval=1min");
    expect(seenUrl).toContain("timezone=UTC");
    expect(tick).toEqual({
      symbol: "XAGUSD",
      ts: 1730000000 * 1000,
      last: 3725.1,
    });
  });

  it("bid/ask (chuoi) neu co thi parse; volume /quote KHONG map sang tick", async () => {
    const p = makeProvider(async () =>
      jsonResponse(200, {
        close: 3725.1,
        bid: "3724.90",
        ask: "3725.30",
        volume: 987654,
        timestamp: 1730000000,
      }),
    );
    const tick = await p.latestQuote("XAGUSD");
    expect(tick.bid).toBe(3724.9);
    expect(tick.ask).toBe(3725.3);
    expect(tick.volume).toBeUndefined();
  });

  it("thieu timestamp: dung datetime theo UTC (nhu serverTime, ADR-0025)", async () => {
    const p = makeProvider(async () =>
      jsonResponse(200, { close: "3725.10", datetime: "2026-12-02 10:00:00" }),
    );
    const tick = await p.latestQuote("XAGUSD");
    expect(tick.ts).toBe(Date.UTC(2026, 11, 2, 10, 0, 0));
  });

  it("thieu ca timestamp lan datetime: throw, khong doan gio", async () => {
    const p = makeProvider(async () => jsonResponse(200, { close: "3725.10" }));
    await expect(p.latestQuote("XAGUSD")).rejects.toThrow("thieu timestamp");
  });

  it("thieu close: throw, khong tra tick gia 0", async () => {
    const p = makeProvider(async () => jsonResponse(200, { timestamp: 1730000000 }));
    await expect(p.latestQuote("XAGUSD")).rejects.toThrow("thieu close");
  });

  it("close khong phai so (chuoi rac): throw", async () => {
    const p = makeProvider(async () => jsonResponse(200, { close: "n/a", timestamp: 1730000000 }));
    await expect(p.latestQuote("XAGUSD")).rejects.toThrow("thieu close");
  });

  it("payload loi {code 401} -> HttpError 401 (key loi, engine dung poll)", async () => {
    const p = makeProvider(async () =>
      jsonResponse(200, { code: 401, message: "Invalid API key", status: "error" }),
    );
    await expect(p.latestQuote("XAGUSD")).rejects.toMatchObject({
      name: "HttpError",
      status: 401,
      message: "Invalid API key",
    });
  });

  it("HTTP 429 -> HttpError 429", async () => {
    const p = makeProvider(async () =>
      jsonResponse(429, { code: 429, message: "Too many requests" }),
    );
    await expect(p.latestQuote("XAGUSD")).rejects.toMatchObject({
      name: "HttpError",
      status: 429,
    });
  });

  it("chua co key: throw nhu history/serverTime, khong goi fetch", async () => {
    let calls = 0;
    const p = makeProvider(async () => {
      calls++;
      return jsonResponse(200, {});
    }, emptyStore);
    await expect(p.latestQuote("XAGUSD")).rejects.toThrow("Chua cau hinh API key Twelve Data");
    expect(calls).toBe(0);
  });
});
