import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ApiKeyStore } from "@goldpulse/providers";
import { FRED_ATTRIBUTION, FRED_SERIES, FredMacroContextSource } from "./fred.js";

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
  getKey: async () => "test-fred-key",
};

describe("FredMacroContextSource", () => {
  it("parse fixture: bo value '.'; giu date/value dung", async () => {
    const { fetchImpl, urls } = mockFetch(loadFixture("fred-observations.json"));
    const src = new FredMacroContextSource({ apiKeyStore: keyStore, fetchImpl });
    const points = await src.fetchSeries(FRED_SERIES.CPI, "2026-09-01", "2026-11-01");

    expect(points).toHaveLength(2);
    expect(points[0]).toEqual({
      seriesId: "CPIAUCSL",
      date: "2026-09-01",
      value: 324.8,
    });
    expect(points[1]?.date).toBe("2026-10-01");
    expect(points[1]?.value).toBeCloseTo(325.1, 10);

    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("api.stlouisfed.org/fred/series/observations?");
    expect(urls[0]).toContain("series_id=CPIAUCSL");
    expect(urls[0]).toContain("file_type=json");
    expect(urls[0]).toContain("observation_start=2026-09-01");
    expect(urls[0]).toContain("observation_end=2026-11-01");
  });

  it("thieu key -> loi ro rang, khong goi mang", async () => {
    const { fetchImpl, urls } = mockFetch({ observations: [] });
    const src = new FredMacroContextSource({ fetchImpl });
    await expect(src.fetchSeries("CPIAUCSL")).rejects.toThrow(/Chua cau hinh API key FRED/);
    expect(urls).toHaveLength(0);
  });

  it("HTTP 401 -> throw", async () => {
    const { fetchImpl } = mockFetch({ error_message: "bad key" }, 401);
    const src = new FredMacroContextSource({ apiKeyStore: keyStore, fetchImpl });
    await expect(src.fetchSeries("CPIAUCSL")).rejects.toThrow(/status 401/);
  });

  it("observations khong phai mang -> []; dong loi bi bo", async () => {
    const { fetchImpl } = mockFetch({ observations: [{ date: "2026-01-01" }] });
    const src = new FredMacroContextSource({ apiKeyStore: keyStore, fetchImpl });
    await expect(src.fetchSeries("UNRATE")).resolves.toEqual([]);
  });

  it("hang series + attribution dung theo tai lieu", () => {
    expect(FRED_SERIES.CPI).toBe("CPIAUCSL");
    expect(FRED_SERIES.UNEMPLOYMENT).toBe("UNRATE");
    expect(FRED_SERIES.FED_FUNDS).toBe("FEDFUNDS");
    expect(FRED_SERIES.TREASURY_10Y).toBe("DGS10");
    expect(FRED_ATTRIBUTION).toContain("Federal Reserve Bank of St. Louis");
  });
});
