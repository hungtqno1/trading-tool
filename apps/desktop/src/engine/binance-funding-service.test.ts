/**
 * Test SRC-MAP lat 5 — Binance funding/OI mo ta (R3 §3.7):
 * parse phong thu, poll 5 phut chi khi symbol lien quan live,
 * 429/418 backoff 15 phut + an muc, hang loi bi bo rieng,
 * du lieu cu thi an. Mock fetch, khong goi mang that.
 */
import { describe, expect, it } from "vitest";
import {
  BinanceFundingService,
  BINANCE_FUNDING_BACKOFF_MS,
  BINANCE_FUNDING_POLL_INTERVAL_MS,
  BINANCE_FUNDING_STALE_MS,
  formatFundingPct,
  formatOpenInterest,
  parseOpenInterest,
  parsePremiumIndex,
} from "./binance-funding-service.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Fetch mock theo symbol trong URL; ghi lai URL da goi. */
function mockFetch(
  handler: (url: string) => Response | Promise<Response>,
): { fetchImpl: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    return handler(url);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

function okHandler(url: string): Response {
  if (url.includes("premiumIndex")) {
    return jsonResponse({
      symbol: "BTCUSDT",
      lastFundingRate: "0.00010000",
      nextFundingTime: 1_800_000_000_000,
    });
  }
  return jsonResponse({ symbol: "BTCUSDT", openInterest: "12345.678", time: 1 });
}

function makeService(fetchImpl: typeof fetch, nowRef: { now: number }) {
  return new BinanceFundingService({
    fetchImpl,
    wantedSymbols: () => ["BTCUSDT"],
    isLive: () => true,
    now: () => nowRef.now,
  });
}

describe("parse phong thu", () => {
  it("premiumIndex hop le -> % + moc funding tiep theo", () => {
    expect(
      parsePremiumIndex({ lastFundingRate: "-0.00050000", nextFundingTime: 123_000 }),
    ).toEqual({ fundingRatePct: -0.05, nextFundingTimeMs: 123_000 });
  });

  it("premiumIndex sai dinh dang -> null, khong bia so", () => {
    expect(parsePremiumIndex(null)).toBeNull();
    expect(parsePremiumIndex({})).toBeNull();
    expect(parsePremiumIndex({ lastFundingRate: "abc" })).toBeNull();
    expect(parsePremiumIndex({ lastFundingRate: "" })).toBeNull();
  });

  it("openInterest hop le / sai -> so / null", () => {
    expect(parseOpenInterest({ openInterest: "987.5" })).toBe(987.5);
    expect(parseOpenInterest({ openInterest: "-1" })).toBeNull();
    expect(parseOpenInterest({})).toBeNull();
    expect(parseOpenInterest("x")).toBeNull();
  });

  it("format funding/OI theo ngon ngu", () => {
    expect(formatFundingPct(0.01, "vi")).toBe("+0,0100%");
    expect(formatFundingPct(-0.05, "en")).toBe("-0.0500%");
    expect(formatFundingPct(0, "en")).toBe("0.0000%");
    expect(formatOpenInterest(12345.678, "en")).toBe("12,345.68");
  });
});

describe("BinanceFundingService poll", () => {
  it("poll thanh cong -> 3 hang, chi poll lai sau 5 phut", async () => {
    const { fetchImpl, calls } = mockFetch(okHandler);
    const nowRef = { now: 1_000_000 };
    const svc = makeService(fetchImpl, nowRef);
    await svc.tick();
    expect(svc.current()).toHaveLength(3);
    expect(svc.current()[0]?.fundingRatePct).toBeCloseTo(0.01);
    expect(svc.current()[0]?.openInterest).toBeCloseTo(12345.678);
    const afterFirst = calls.length;
    nowRef.now += BINANCE_FUNDING_POLL_INTERVAL_MS - 1;
    await svc.tick();
    expect(calls.length).toBe(afterFirst);
    nowRef.now += 1;
    await svc.tick();
    expect(calls.length).toBeGreaterThan(afterFirst);
  });

  it("symbol khong lien quan / demo -> khong poll", async () => {
    const { fetchImpl, calls } = mockFetch(okHandler);
    const svc = new BinanceFundingService({
      fetchImpl,
      wantedSymbols: () => ["XAGUSD"],
      isLive: () => true,
      now: () => 1_000_000,
    });
    await svc.tick();
    expect(calls).toHaveLength(0);
    const demo = new BinanceFundingService({
      fetchImpl,
      wantedSymbols: () => ["BTCUSDT"],
      isLive: () => false,
      now: () => 1_000_000,
    });
    await demo.tick();
    expect(calls).toHaveLength(0);
  });

  it("XAUUSDT loi -> chi an hang do, BTC/ETH van hien", async () => {
    const { fetchImpl } = mockFetch((url) =>
      url.includes("XAUUSDT") ? jsonResponse({ code: -1121 }, 400) : okHandler(url),
    );
    const svc = makeService(fetchImpl, { now: 1_000_000 });
    await svc.tick();
    expect(svc.current().map((r) => r.symbol)).toEqual(["BTCUSDT", "ETHUSDT"]);
  });

  it("openInterest loi rieng -> hang van hien funding, OI null", async () => {
    const { fetchImpl } = mockFetch((url) =>
      url.includes("openInterest") ? jsonResponse({}, 500) : okHandler(url),
    );
    const svc = makeService(fetchImpl, { now: 1_000_000 });
    await svc.tick();
    expect(svc.current()).toHaveLength(3);
    expect(svc.current()[0]?.openInterest).toBeNull();
  });

  it("429 -> an muc + backoff 15 phut khong goi lai", async () => {
    let limited = true;
    const { fetchImpl, calls } = mockFetch((url) =>
      limited ? jsonResponse({}, 429) : okHandler(url),
    );
    const nowRef = { now: 1_000_000 };
    const svc = makeService(fetchImpl, nowRef);
    await svc.tick();
    expect(svc.current()).toEqual([]);
    const afterLimit = calls.length;
    limited = false;
    nowRef.now += BINANCE_FUNDING_BACKOFF_MS - 1;
    await svc.tick();
    expect(calls.length).toBe(afterLimit);
    nowRef.now += 1;
    await svc.tick();
    expect(svc.current()).toHaveLength(3);
  });

  it("du lieu cu hon nguong -> an muc", async () => {
    const { fetchImpl } = mockFetch(okHandler);
    const nowRef = { now: 1_000_000 };
    const svc = makeService(fetchImpl, nowRef);
    await svc.tick();
    expect(svc.current()).toHaveLength(3);
    nowRef.now += BINANCE_FUNDING_STALE_MS + 1;
    expect(svc.current()).toEqual([]);
  });
});
