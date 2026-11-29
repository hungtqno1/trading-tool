import { describe, expect, it } from "vitest";
import {
  DEFAULT_NEWS_ENTITY_MAP,
  filterEvents,
  filterNews,
  invertNewsEntityMap,
  isHighImpact,
  mapEventToSymbols,
  mapSymbolToNewsEntities,
  ruleMatchesEvent,
} from "./mapping.js";
import type { EconomicEvent, NewsItem, SymbolEventRule } from "./types.js";

function makeEvent(over: Partial<EconomicEvent> = {}): EconomicEvent {
  return {
    id: "evt-1",
    title: "Nonfarm Payrolls",
    country: "US",
    currency: "USD",
    indicator: "non_farm_payrolls",
    scheduledAt: 1_796_391_000_000,
    impact: "high",
    symbols: [],
    ...over,
  };
}

function makeNews(over: Partial<NewsItem> = {}): NewsItem {
  return {
    id: "n1",
    title: "Gold rallies",
    source: "Example",
    url: "https://example.com/1",
    publishedAt: 1_000,
    symbols: ["XAUUSD"],
    entities: ["GOLD"],
    ...over,
  };
}

describe("mapEventToSymbols — quy tac mac dinh", () => {
  it("NFP -> ca 4 symbol", () => {
    expect(mapEventToSymbols(makeEvent())).toEqual(
      expect.arrayContaining(["XAUUSD", "XAGUSD", "BTCUSDT", "ETHUSDT"]),
    );
  });

  it("FOMC (keyword) -> ca 4 symbol", () => {
    const e = makeEvent({
      indicator: "fomc_statement",
      title: "FOMC Statement",
    });
    expect(mapEventToSymbols(e)).toEqual(
      expect.arrayContaining(["XAUUSD", "XAGUSD", "BTCUSDT", "ETHUSDT"]),
    );
  });

  it("CPI -> ca 4 symbol", () => {
    const e = makeEvent({ indicator: "cpi", title: "Consumer Price Index" });
    expect(mapEventToSymbols(e)).toEqual(
      expect.arrayContaining(["XAUUSD", "XAGUSD", "BTCUSDT", "ETHUSDT"]),
    );
  });

  it("tu khoa gold -> chi vang/bac", () => {
    const e = makeEvent({
      indicator: "gold_reserves",
      title: "Central bank gold reserves rise",
      impact: "low",
    });
    expect(mapEventToSymbols(e).sort()).toEqual(["XAGUSD", "XAUUSD"]);
  });

  it("tu khoa crypto -> chi coin", () => {
    const e = makeEvent({
      indicator: "crypto_flows",
      title: "Bitcoin ETF flows",
      impact: "low",
    });
    expect(mapEventToSymbols(e).sort()).toEqual(["BTCUSDT", "ETHUSDT"]);
  });

  it("su kien khong lien quan -> [] (khong doan mo)", () => {
    const e = makeEvent({
      indicator: "retail_sales",
      title: "Retail Sales",
      impact: "low",
    });
    expect(mapEventToSymbols(e)).toEqual([]);
  });
});

describe("ruleMatchesEvent — dieu kien AND", () => {
  it("currency khong khop thi khong khop quy tac", () => {
    const rule: SymbolEventRule = {
      indicators: ["cpi"],
      currencies: ["USD"],
      symbols: ["XAUUSD"],
    };
    expect(ruleMatchesEvent(rule, makeEvent({ indicator: "cpi", currency: "EUR" }))).toBe(false);
    expect(ruleMatchesEvent(rule, makeEvent({ indicator: "cpi", currency: "USD" }))).toBe(true);
  });

  it("bang quy tac tuy chinh duoc them ma khong sua code", () => {
    const custom: SymbolEventRule[] = [{ indicators: ["retail_sales"], symbols: ["XAUUSD"] }];
    const e = makeEvent({ indicator: "retail_sales", title: "Retail Sales" });
    expect(mapEventToSymbols(e, custom)).toEqual(["XAUUSD"]);
    expect(mapEventToSymbols(e, [])).toEqual([]);
  });
});

describe("mapSymbolToNewsEntities", () => {
  it("XAUUSD -> GOLD, XAU (mac dinh, chua kiem chung live)", () => {
    expect(mapSymbolToNewsEntities("XAUUSD")).toEqual(["GOLD", "XAU"]);
    expect(mapSymbolToNewsEntities("BTCUSDT")).toEqual(["BTC"]);
  });

  it("symbol la -> tra chinh no; entityMap tuy chinh ghi de duoc", () => {
    expect(mapSymbolToNewsEntities("EURUSD")).toEqual(["EURUSD"]);
    expect(mapSymbolToNewsEntities("XAUUSD", { XAUUSD: ["XAUUSD"] })).toEqual(["XAUUSD"]);
  });

  it("invertNewsEntityMap dao nguoc dung", () => {
    const inv = invertNewsEntityMap(DEFAULT_NEWS_ENTITY_MAP);
    expect(inv.get("GOLD")).toEqual(["XAUUSD"]);
    expect(inv.get("BTC")).toEqual(["BTCUSDT"]);
  });
});

describe("isHighImpact / filterEvents / filterNews", () => {
  it("isHighImpact chi true khi impact='high'", () => {
    expect(isHighImpact(makeEvent())).toBe(true);
    expect(isHighImpact(makeEvent({ impact: "medium" }))).toBe(false);
  });

  it("filterEvents loc theo symbol, khoang thoi gian, minImpact; sap tang dan", () => {
    const events = [
      makeEvent({ id: "a", scheduledAt: 1000, impact: "low", symbols: ["XAUUSD"] }),
      makeEvent({ id: "b", scheduledAt: 3000, impact: "high", symbols: ["BTCUSDT"] }),
      makeEvent({ id: "c", scheduledAt: 2000, impact: "medium", symbols: ["XAUUSD"] }),
    ];
    expect(filterEvents(events, { symbols: ["XAUUSD"] }).map((e) => e.id)).toEqual(["a", "c"]);
    expect(filterEvents(events, { minImpact: "high" }).map((e) => e.id)).toEqual(["b"]);
    expect(filterEvents(events, { from: 1500, to: 2500 }).map((e) => e.id)).toEqual(["c"]);
    expect(filterEvents(events, {}).map((e) => e.id)).toEqual(["a", "c", "b"]);
  });

  it("filterNews loc theo symbol + khoang, moi nhat truoc", () => {
    const items = [
      makeNews({ id: "n1", publishedAt: 1000, symbols: ["XAUUSD"] }),
      makeNews({ id: "n2", publishedAt: 3000, symbols: ["BTCUSDT"] }),
      makeNews({ id: "n3", publishedAt: 2000, symbols: ["XAUUSD"] }),
    ];
    expect(filterNews(items, ["XAUUSD"]).map((n) => n.id)).toEqual(["n3", "n1"]);
    expect(filterNews(items, undefined, 1500, 2500).map((n) => n.id)).toEqual(["n3"]);
    expect(filterNews(items).map((n) => n.id)).toEqual(["n2", "n3", "n1"]);
  });
});
