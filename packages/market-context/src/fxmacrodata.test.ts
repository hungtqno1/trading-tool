import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FxMacroDataCalendarSource } from "./fxmacrodata.js";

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

/** Mock fetch tra response theo URL (calendar vs announcements-latest). */
function mockFetchByUrl(
  bodies: Record<string, unknown>,
  status = 200,
): {
  fetchImpl: typeof fetch;
  urls: string[];
} {
  const urls: string[] = [];
  const fetchImpl = (async (url: string | URL | Request) => {
    const u = String(url);
    urls.push(u);
    const key = Object.keys(bodies).find((k) => u.includes(k)) ?? "";
    return jsonResponse(status, bodies[key]);
  }) as unknown as typeof fetch;
  return { fetchImpl, urls };
}

describe("FxMacroDataCalendarSource", () => {
  it("parse fixture calendar that: field, impact, symbols map dung", async () => {
    const { fetchImpl, urls } = mockFetchByUrl({
      "/calendar/usd": loadFixture("fxmacrodata-calendar.json"),
    });
    const src = new FxMacroDataCalendarSource({ fetchImpl });
    const events = await src.fetchEvents({});

    // 7 row trong fixture, 1 row hong (thieu announcement_datetime) bi bo.
    expect(events).toHaveLength(6);
    expect(urls[0]).toContain("https://api.fxmacrodata.com/v1/calendar/usd");

    const nfp = events.find((e) => e.indicator === "non_farm_payrolls");
    expect(nfp?.id).toBe("usd_non_farm_payrolls_1796391000");
    expect(nfp?.title).toBe("Nonfarm Payrolls");
    expect(nfp?.country).toBe("US");
    expect(nfp?.currency).toBe("USD");
    expect(nfp?.scheduledAt).toBe(1_796_391_000_000);
    expect(nfp?.impact).toBe("high");
    expect(nfp?.source).toBe("Bureau of Labor Statistics news release schedule");
    expect(nfp?.symbols.sort()).toEqual(["BTCUSDT", "ETHUSDT", "XAGUSD", "XAUUSD"]);
    // Lich tuong lai: chua co actual/forecast/previous.
    expect(nfp?.actual).toBeUndefined();
    expect(nfp?.forecast).toBeUndefined();
    expect(nfp?.previous).toBeUndefined();

    const construction = events.find((e) => e.indicator === "construction_spending");
    expect(construction?.impact).toBe("low");
    expect(construction?.symbols).toEqual([]);

    const claims = events.find((e) => e.indicator === "initial_jobless_claims");
    expect(claims?.impact).toBe("medium");
    expect(claims?.symbols).toContain("XAUUSD");
  });

  it("loc minImpact=high chi giu su kien high; loc theo symbol", async () => {
    const { fetchImpl } = mockFetchByUrl({
      "/calendar/usd": loadFixture("fxmacrodata-calendar.json"),
    });
    const src = new FxMacroDataCalendarSource({ fetchImpl });

    const high = await src.fetchEvents({ minImpact: "high" });
    expect(high).toHaveLength(4);
    expect(high.every((e) => e.impact === "high")).toBe(true);

    const gold = await src.fetchEvents({ symbols: ["XAUUSD"] });
    expect(gold.length).toBeGreaterThan(0);
    expect(gold.every((e) => e.symbols.includes("XAUUSD"))).toBe(true);

    const range = await src.fetchEvents({
      from: 1_796_304_600_000,
      to: 1_796_304_600_000,
    });
    expect(range.map((e) => e.indicator)).toEqual(["initial_jobless_claims"]);
  });

  it("enrichWithActuals: chi dien su kien da cong bo khop announcement_datetime", async () => {
    const { fetchImpl, urls } = mockFetchByUrl({
      "/calendar/usd": loadFixture("fxmacrodata-calendar.json"),
      "/announcements/usd/latest": loadFixture("fxmacrodata-announcements-latest.json"),
    });
    const src = new FxMacroDataCalendarSource({ fetchImpl });
    const events = await src.fetchEvents({});
    const enriched = await src.enrichWithActuals(events);

    // Row 06/11 khop latest (announcement_datetime 1793971800).
    const past = enriched.find((e) => e.scheduledAt === 1_793_971_800_000);
    expect(past?.actual).toBe(3.1);
    expect(past?.previous).toBe(3.2);
    expect(past?.forecast).toBeUndefined();

    // Row tuong lai 04/12 khong khop latest -> giu undefined.
    const future = enriched.filter((e) => e.scheduledAt === 1_796_391_000_000);
    expect(future.length).toBe(3);
    expect(future.every((e) => e.actual === undefined)).toBe(true);

    expect(urls.some((u) => u.includes("/announcements/usd/latest"))).toBe(true);
  });

  it("enrichWithActuals voi danh sach rong khong goi mang", async () => {
    const { fetchImpl, urls } = mockFetchByUrl({});
    const src = new FxMacroDataCalendarSource({ fetchImpl });
    await expect(src.enrichWithActuals([])).resolves.toEqual([]);
    expect(urls).toHaveLength(0);
  });

  it("HTTP 400 -> throw (khong retry); currency tuy chinh doi path", async () => {
    const { fetchImpl } = mockFetchByUrl({ "/calendar/eur": { data: [] } }, 400);
    const src = new FxMacroDataCalendarSource({ fetchImpl, currency: "EUR" });
    await expect(src.fetchEvents({})).rejects.toThrow(/status 400/);
  });

  it("market_tier lam fallback khi thieu event_importance", async () => {
    const body = {
      currency: "USD",
      data: [
        {
          calendar_event_id: "usd_x_1",
          name: "Tier1 Event",
          release: "tier1_test",
          country_code: "US",
          announcement_datetime: 1_800_000_000,
          market_tier: 1,
        },
        {
          calendar_event_id: "usd_x_2",
          name: "Tier2 Event",
          release: "tier2_test",
          country_code: "US",
          announcement_datetime: 1_800_000_000,
          market_tier: 2,
        },
      ],
    };
    const { fetchImpl } = mockFetchByUrl({ "/calendar/usd": body });
    const src = new FxMacroDataCalendarSource({ fetchImpl });
    const events = await src.fetchEvents({});
    expect(events.find((e) => e.id === "usd_x_1")?.impact).toBe("high");
    expect(events.find((e) => e.id === "usd_x_2")?.impact).toBe("medium");
  });
});
