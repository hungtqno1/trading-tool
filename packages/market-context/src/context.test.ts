import { describe, expect, it } from "vitest";
import { MarketContext } from "./context.js";
import type {
  CalendarQuery,
  EconomicEvent,
  ICalendarSource,
  IMacroContextSource,
  INewsSource,
  MacroContextPoint,
  NewsItem,
  NewsQuery,
} from "./types.js";

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function newsItem(over: Partial<NewsItem> = {}): NewsItem {
  return {
    id: "n1",
    title: "t",
    source: "s",
    url: "https://example.com/1",
    publishedAt: 1000,
    symbols: ["XAUUSD"],
    entities: ["GOLD"],
    ...over,
  };
}

function event(over: Partial<EconomicEvent> = {}): EconomicEvent {
  return {
    id: "e1",
    title: "Nonfarm Payrolls",
    country: "US",
    currency: "USD",
    indicator: "non_farm_payrolls",
    scheduledAt: 2000,
    impact: "high",
    symbols: [],
    ...over,
  };
}

class FakeNews implements INewsSource {
  readonly id = "fake-news";
  constructor(private readonly items: NewsItem[]) {}
  fetchNews(_query: NewsQuery): Promise<NewsItem[]> {
    return Promise.resolve([...this.items]);
  }
}

class FakeCalendar implements ICalendarSource {
  readonly id = "fake-calendar";
  constructor(private readonly events: EconomicEvent[]) {}
  fetchEvents(_query: CalendarQuery): Promise<EconomicEvent[]> {
    return Promise.resolve([...this.events]);
  }
}

class FakeMacro implements IMacroContextSource {
  readonly id = "fake-macro";
  constructor(private readonly points: MacroContextPoint[]) {}
  fetchSeries(seriesId: string, _from?: string, _to?: string): Promise<MacroContextPoint[]> {
    return Promise.resolve(this.points.filter((p) => p.seriesId === seriesId));
  }
}

class FailingNews implements INewsSource {
  readonly id = "failing-news";
  fetchNews(_query: NewsQuery): Promise<NewsItem[]> {
    return Promise.reject(new Error("boom"));
  }
}

/** Nguon tin doi du lieu theo so lan goi — dung cho test subscribe. */
class EvolvingNews implements INewsSource {
  readonly id = "evolving-news";
  calls = 0;
  fetchNews(_query: NewsQuery): Promise<NewsItem[]> {
    this.calls += 1;
    const items = [newsItem({ id: "n1", url: "https://example.com/1" })];
    if (this.calls >= 2) {
      items.push(newsItem({ id: "n2", url: "https://example.com/2" }));
    }
    return Promise.resolve(items);
  }
}

describe("MarketContext", () => {
  it("getNews: gop nhieu nguon, khu trung theo url, moi nhat truoc", async () => {
    const ctx = new MarketContext({
      newsSources: [
        new FakeNews([
          newsItem({ id: "a", url: "https://example.com/a", publishedAt: 1000 }),
          newsItem({ id: "b", url: "https://example.com/b", publishedAt: 3000 }),
        ]),
        new FakeNews([
          newsItem({ id: "b2", url: "https://example.com/b", publishedAt: 3000 }),
          newsItem({ id: "c", url: "https://example.com/c", publishedAt: 2000 }),
        ]),
      ],
    });
    const items = await ctx.getNews({ symbols: ["XAUUSD"] });
    expect(items.map((n) => n.url)).toEqual([
      "https://example.com/b",
      "https://example.com/c",
      "https://example.com/a",
    ]);
  });

  it("getNews: mot nguon loi van tra du lieu nguon con lai", async () => {
    const ctx = new MarketContext({
      newsSources: [new FailingNews(), new FakeNews([newsItem()])],
    });
    const items = await ctx.getNews({ symbols: ["XAUUSD"] });
    expect(items).toHaveLength(1);
  });

  it("getEvents: khu trung theo id, map symbols khi nguon chua map, loc minImpact", async () => {
    const ctx = new MarketContext({
      calendarSources: [
        new FakeCalendar([
          event({ id: "e1" }),
          event({ id: "e2", impact: "low", indicator: "retail_sales", title: "Retail Sales" }),
        ]),
        new FakeCalendar([event({ id: "e1" })]),
      ],
    });
    const all = await ctx.getEvents({});
    expect(all.map((e) => e.id)).toEqual(["e1", "e2"]);
    // e1 la NFP, nguon de symbols rong -> context map theo quy tac mac dinh.
    expect(all[0]?.symbols).toContain("XAUUSD");
    // e2 khong khop quy tac nao -> symbols rong.
    expect(all[1]?.symbols).toEqual([]);

    const high = await ctx.getHighImpactEvents({});
    expect(high.map((e) => e.id)).toEqual(["e1"]);

    const upcoming = await ctx.getUpcomingEvents("BTCUSDT", 0, 5000);
    expect(upcoming.map((e) => e.id)).toEqual(["e1"]);
  });

  it("getMacroSeries: gop + khu trung theo ngay, sap theo ngay", async () => {
    const ctx = new MarketContext({
      macroSources: [
        new FakeMacro([
          { seriesId: "CPIAUCSL", date: "2026-10-01", value: 325.1 },
          { seriesId: "CPIAUCSL", date: "2026-09-01", value: 324.8 },
        ]),
        new FakeMacro([
          { seriesId: "CPIAUCSL", date: "2026-10-01", value: 325.1 },
          { seriesId: "CPIAUCSL", date: "2026-11-01", value: 325.4 },
        ]),
      ],
    });
    const points = await ctx.getMacroSeries("CPIAUCSL");
    expect(points.map((p) => p.date)).toEqual(["2026-09-01", "2026-10-01", "2026-11-01"]);
  });

  it("subscribeNews: moi bai chi phat 1 lan; bai moi phat o ky sau; huy thi dung", async () => {
    const source = new EvolvingNews();
    const ctx = new MarketContext({ newsSources: [source] });
    const seen: string[] = [];
    const unsub = ctx.subscribeNews(
      { symbols: ["XAUUSD"] },
      (item) => {
        seen.push(item.id);
      },
      { intervalMs: 50 },
    );

    await sleep(30);
    expect(seen).toEqual(["n1"]);
    await sleep(60);
    expect(seen).toEqual(["n1", "n2"]);
    unsub();
    const callsAfterUnsub = source.calls;
    await sleep(120);
    expect(source.calls).toBe(callsAfterUnsub);
  });

  it("subscribeEvents: loi poll goi onError va van poll tiep", async () => {
    let calls = 0;
    const flaky: ICalendarSource = {
      id: "flaky",
      fetchEvents: (_q: CalendarQuery) => {
        calls += 1;
        if (calls === 1) return Promise.reject(new Error("network down"));
        return Promise.resolve([event({ id: "e9" })]);
      },
    };
    const ctx = new MarketContext({ calendarSources: [flaky] });
    const errors: unknown[] = [];
    const seen: string[] = [];
    const unsub = ctx.subscribeEvents(
      {},
      (e) => {
        seen.push(e.id);
      },
      { intervalMs: 20, onError: (err) => errors.push(err) },
    );
    await sleep(70);
    unsub();
    expect(errors).toHaveLength(1);
    expect(seen).toEqual(["e9"]);
  });
});
