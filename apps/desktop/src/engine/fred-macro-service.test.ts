/**
 * SRC-MAP lat 1 (phan FRED, R3 §3.2 + §6) — noi day bang mock fetch
 * (khong mang that, key gia): fetch dung 4 series, CPI 12 thang dung,
 * ngan sach 4 req/ngay, suy giam khi khong key/loi/429, canh bao so
 * lieu moi (khong canh bao lan fetch dau; DGS10 daily khong canh bao).
 */
import { describe, expect, it } from "vitest";
import { FredMacroContextSource } from "@goldpulse/market-context";
import { containsForbiddenAiWording } from "@goldpulse/decision";
import { FredMacroService, FRED_POLL_INTERVAL_MS, formatMacroAlert } from "./fred-macro-service.js";

const T0 = Date.UTC(2026, 11, 11, 8, 0, 0);

/** Observations gia theo series; CPI 14 thang de tinh 12 thang + ky truoc. */
function observationsFor(seriesId: string, cpiLatestMonth = "2026-10"): unknown {
  if (seriesId === "DGS10") {
    return {
      observations: [
        { date: "2026-12-09", value: "4.28" },
        { date: "2026-12-10", value: "4.32" },
      ],
    };
  }
  if (seriesId === "FEDFUNDS") {
    return {
      observations: [
        { date: "2026-10-01", value: "4.33" },
        { date: "2026-11-01", value: "4.08" },
      ],
    };
  }
  if (seriesId === "UNRATE") {
    return {
      observations: [
        { date: "2026-10-01", value: "4.1" },
        { date: "2026-11-01", value: "4.2" },
      ],
    };
  }
  // CPIAUCSL: 2025-09=300 tang +1/thang; thang moi nhat tuy chon.
  const [ly, lm] = cpiLatestMonth.split("-").map(Number) as [number, number];
  const rows: { date: string; value: string }[] = [];
  for (let i = 13; i >= 0; i -= 1) {
    const total = ly * 12 + (lm - 1) - i;
    const y = Math.floor(total / 12);
    const m = (total % 12) + 1;
    rows.push({
      date: `${y}-${String(m).padStart(2, "0")}-01`,
      value: String(300 + (13 - i)),
    });
  }
  return { observations: rows };
}

interface Harness {
  service: FredMacroService;
  urls: string[];
  notices: string[];
  setNow: (ms: number) => void;
  setStatus: (status: number) => void;
  setCpiLatestMonth: (month: string) => void;
  setHasKey: (has: boolean) => void;
}

function harness(opts: { hasKey?: boolean; lang?: "vi" | "en" } = {}): Harness {
  const urls: string[] = [];
  const notices: string[] = [];
  let now = T0;
  let status = 200;
  let cpiLatestMonth = "2026-10";
  let hasKey = opts.hasKey ?? true;
  const fetchImpl = (async (url: string | URL | Request) => {
    const u = String(url);
    urls.push(u);
    const seriesId = new URL(u).searchParams.get("series_id") ?? "";
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: () => null },
      json: async () => observationsFor(seriesId, cpiLatestMonth),
    } as unknown as Response;
  }) as unknown as typeof fetch;
  const service = new FredMacroService({
    source: new FredMacroContextSource({
      apiKeyStore: { getKey: async () => (hasKey ? "fake-fred-key" : null) },
      fetchImpl,
    }),
    hasKey: async () => hasKey,
    language: () => opts.lang ?? "vi",
    notify: (text) => notices.push(text),
    now: () => now,
  });
  return {
    service,
    urls,
    notices,
    setNow: (ms) => {
      now = ms;
    },
    setStatus: (s) => {
      status = s;
    },
    setCpiLatestMonth: (m) => {
      cpiLatestMonth = m;
    },
    setHasKey: (h) => {
      hasKey = h;
    },
  };
}

describe("FredMacroService — noi day + tinh toan (mock fetch, key gia)", () => {
  it("fetch dung 4 series, snapshot dung gia tri + CPI 12 thang + ky truoc", async () => {
    const h = harness();
    await h.service.refresh();
    expect(h.urls).toHaveLength(4);
    const series = h.urls.map((u) => new URL(u).searchParams.get("series_id")).sort();
    expect(series).toEqual(["CPIAUCSL", "DGS10", "FEDFUNDS", "UNRATE"]);
    const snap = h.service.current();
    expect(snap?.treasury10y.value).toBeCloseTo(4.32, 10);
    expect(snap?.treasury10y.change).toBeCloseTo(0.04, 10);
    expect(snap?.fedFunds.change).toBeCloseTo(-0.25, 10);
    // CPI moi nhat 2026-10 = 313, cach day 12 thang = 301; ky truoc 312/300.
    expect(snap?.cpi12m.value).toBeCloseTo((313 / 301 - 1) * 100, 10);
    expect(snap?.cpi12m.previous).toBeCloseTo(4.0, 10);
    expect(snap?.unemployment.value).toBeCloseTo(4.2, 10);
    // Lan fetch dau chi lap moc — khong canh bao.
    expect(h.notices).toEqual([]);
  });

  it("ngan sach: trong ngay khong fetch lai (cache); qua 24h fetch ky moi", async () => {
    const h = harness();
    await h.service.refresh();
    h.setNow(T0 + 60 * 60 * 1000);
    await h.service.refresh();
    expect(h.urls).toHaveLength(4);
    h.setNow(T0 + FRED_POLL_INTERVAL_MS);
    await h.service.refresh();
    expect(h.urls).toHaveLength(8);
  });
});

describe("FredMacroService — suy giam D-SRC-03", () => {
  it("khong key -> khong fetch, khong loi, snapshot null; co key sau thi fetch ngay", async () => {
    const h = harness({ hasKey: false });
    await expect(h.service.refresh()).resolves.toBeUndefined();
    expect(h.urls).toHaveLength(0);
    expect(h.service.current()).toBeNull();
    h.setHasKey(true);
    await h.service.onCredentialChanged();
    expect(h.urls).toHaveLength(4);
    expect(h.service.current()).not.toBeNull();
    // Mat key -> an the ngay.
    h.setHasKey(false);
    await h.service.onCredentialChanged();
    expect(h.service.current()).toBeNull();
  });

  it("fetch loi 500 -> snapshot null, khong canh bao, khong throw, dung toi ky sau", async () => {
    const h = harness();
    h.setStatus(500);
    await expect(h.service.refresh()).resolves.toBeUndefined();
    expect(h.service.current()).toBeNull();
    expect(h.notices).toEqual([]);
    const calls = h.urls.length;
    h.setStatus(200);
    h.setNow(T0 + 60 * 60 * 1000);
    await h.service.refresh();
    expect(h.urls).toHaveLength(calls); // chua het ky 24h: khong thu lai
  });

  it("429 -> snapshot null, khong canh bao, khong vong qua gioi han", async () => {
    const h = harness();
    h.setStatus(429);
    await expect(h.service.refresh()).resolves.toBeUndefined();
    expect(h.service.current()).toBeNull();
    expect(h.notices).toEqual([]);
    const calls = h.urls.length;
    h.setNow(T0 + 12 * 60 * 60 * 1000);
    await h.service.refresh();
    expect(h.urls).toHaveLength(calls);
  });
});

describe("FredMacroService — canh bao so lieu moi", () => {
  it("ky CPI moi trong luc app chay -> 1 canh bao vi, so thuan kem ky truoc", async () => {
    const h = harness();
    await h.service.refresh();
    expect(h.notices).toEqual([]);
    h.setCpiLatestMonth("2026-11");
    h.setNow(T0 + FRED_POLL_INTERVAL_MS);
    await h.service.refresh();
    expect(h.notices).toHaveLength(1);
    expect(h.notices[0]).toContain("Số liệu mới: Lạm phát CPI 12 tháng");
    expect(h.notices[0]).toContain("kỳ trước");
    expect(containsForbiddenAiWording(h.notices)).toBe(false);
  });

  it("chi DGS10 co ngay moi (daily) -> khong canh bao, the van cap nhat", async () => {
    const h = harness();
    await h.service.refresh();
    h.setNow(T0 + FRED_POLL_INTERVAL_MS);
    await h.service.refresh();
    expect(h.notices).toEqual([]);
    expect(h.service.current()).not.toBeNull();
  });

  it("formatMacroAlert en + ranh gioi chu (AI-15 mo rong)", async () => {
    const h = harness({ lang: "en" });
    await h.service.refresh();
    const snap = h.service.current();
    expect(snap).not.toBeNull();
    if (snap === null) return;
    const text = formatMacroAlert(snap, ["cpi12m", "unemployment"], "en");
    expect(text).toContain("New data: CPI inflation (12-month)");
    expect(text).toContain("US unemployment rate 4.2% (previous 4.1%)");
    expect(containsForbiddenAiWording([text])).toBe(false);
    const lower = text.toLowerCase();
    for (const banned of ["buy", "sell", "leverage", "lot"]) {
      expect(lower).not.toContain(banned);
    }
  });
});
