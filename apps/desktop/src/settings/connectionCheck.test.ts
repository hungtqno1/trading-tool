import { describe, expect, it } from "vitest";
import { InMemoryCredentialStore } from "@goldpulse/providers/src/credentials.js";
import { testProviderConnection } from "./connectionCheck.js";

/** Toàn bộ test dùng GIÁ TRỊ GIẢ + fetch mock — không gọi mạng, không dùng key thật. */
const FAKE_KEY = "FAKE-KEY-0001";
const FAKE_BOT_TOKEN = "123456:FAKE-TELEGRAM-BOT-TOKEN";
const FAKE_CHAT_ID = "987654321";
const NOW_MS = Date.UTC(2026, 10, 29, 0, 2, 0);

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
  } as unknown as Response;
}

/** Fetch mock: định tuyến theo URL, ghi lại mọi lần gọi để assert "không gọi mạng". */
function mockFetch(statusByUrl: (url: string) => { status: number; body: unknown }): {
  fetchImpl: typeof fetch;
  urls: string[];
} {
  const urls: string[] = [];
  const fetchImpl = (async (url: string) => {
    urls.push(url);
    const { status, body } = statusByUrl(url);
    return jsonResponse(status, body);
  }) as unknown as typeof fetch;
  return { fetchImpl, urls };
}

function okPayload(url: string): { status: number; body: unknown } {
  if (url.includes("time_series")) {
    return {
      status: 200,
      body: {
        values: [
          {
            datetime: "2026-11-29 00:01:00",
            open: "2650",
            high: "2653",
            low: "2649",
            close: "2652",
            volume: "12",
          },
        ],
      },
    };
  }
  if (url.includes("/v1/quote")) {
    return {
      status: 200,
      body: {
        ret: 200,
        data: { tick_list: [{ code: "XAUUSD", tick_time: NOW_MS, price: 3652, volume: 0 }] },
      },
    };
  }
  if (url.includes("/v3/instruments/")) {
    return {
      status: 200,
      body: {
        candles: [
          {
            time: "2026-11-29T00:01:00.000Z",
            complete: true,
            bid: { o: "2650", h: "2653", l: "2649", c: "2652" },
          },
        ],
      },
    };
  }
  if (url.includes("/price/XAU/USD")) {
    return { status: 200, body: { price: 2652, timestamp: 1793000000 } };
  }
  if (url.includes("/ping")) {
    return { status: 200, body: { gecko_says: "(V3) To the Moon!" } };
  }
  if (url.includes("/news/all")) {
    return { status: 200, body: { data: [] } };
  }
  if (url.includes("/series/observations")) {
    return { status: 200, body: { observations: [{ date: "2026-11-28", value: "4.1" }] } };
  }
  if (url.includes("/getMe")) {
    return { status: 200, body: { ok: true, result: { username: "FakeGoldPulseBot" } } };
  }
  return { status: 404, body: {} };
}

async function configuredStore(): Promise<InMemoryCredentialStore> {
  const store = new InMemoryCredentialStore();
  await store.set("twelvedata", FAKE_KEY);
  await store.set("alltick", FAKE_KEY);
  await store.set("oanda", FAKE_KEY);
  await store.set("oanda-account", "101-001-1234567-001");
  await store.set("marketaux", FAKE_KEY);
  await store.set("fred", FAKE_KEY);
  await store.set("goldapi", FAKE_KEY);
  await store.set("coingecko", FAKE_KEY);
  await store.set("telegram-bot-token", FAKE_BOT_TOKEN);
  await store.set("telegram-chat-id", FAKE_CHAT_ID);
  return store;
}

const GROUPS = [
  "Twelve Data",
  "AllTick",
  "OANDA",
  "MarketAux",
  "FRED",
  "goldApi.dev",
  "CoinGecko Demo",
  "Telegram",
] as const;

describe("testProviderConnection — cổng chua nhap key thi KHONG goi mang", () => {
  it("moi nhom: chua cau hinh -> ok:false, fetch khong duoc goi", async () => {
    const store = new InMemoryCredentialStore();
    for (const provider of GROUPS) {
      const { fetchImpl, urls } = mockFetch(okPayload);
      const result = await testProviderConnection(provider, store, { fetchImpl, nowMs: NOW_MS });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toContain("Chưa cấu hình");
      expect(urls).toHaveLength(0);
    }
  });

  it("OANDA thieu accountID -> khong goi mang du token da co", async () => {
    const store = new InMemoryCredentialStore();
    await store.set("oanda", FAKE_KEY);
    const { fetchImpl, urls } = mockFetch(okPayload);
    const result = await testProviderConnection("OANDA", store, { fetchImpl, nowMs: NOW_MS });
    expect(result.ok).toBe(false);
    expect(urls).toHaveLength(0);
  });

  it("nhom la -> ok:false, khong goi mang", async () => {
    const store = await configuredStore();
    const { fetchImpl, urls } = mockFetch(okPayload);
    expect(await testProviderConnection("KhongCo", store, { fetchImpl })).toMatchObject({
      ok: false,
    });
    expect(urls).toHaveLength(0);
  });
});

describe("testProviderConnection — da nhap key + mock 200 thi OK", () => {
  it("ca 8 nhom deu ok:true, moi nhom goi dung 1 lan", async () => {
    const store = await configuredStore();
    for (const provider of GROUPS) {
      const { fetchImpl, urls } = mockFetch(okPayload);
      const result = await testProviderConnection(provider, store, { fetchImpl, nowMs: NOW_MS });
      expect(result).toMatchObject({ ok: true });
      if (result.ok) expect(result.detail).toContain("Kết nối OK");
      expect(urls).toHaveLength(1);
    }
  });

  it("Telegram OK hien ten bot (khong hien token)", async () => {
    const store = await configuredStore();
    const { fetchImpl } = mockFetch(okPayload);
    const result = await testProviderConnection("Telegram", store, { fetchImpl });
    expect(result).toEqual({ ok: true, detail: "Kết nối OK — bot @FakeGoldPulseBot trả lời" });
  });
});

describe("testProviderConnection — loi khong lo key", () => {
  it("401 -> bao key sai, ly do khong chua key gia", async () => {
    const store = await configuredStore();
    const { fetchImpl, urls } = mockFetch((url) => {
      if (url.includes("time_series")) return { status: 401, body: { code: 401, message: "x" } };
      return okPayload(url);
    });
    const result = await testProviderConnection("Twelve Data", store, {
      fetchImpl,
      nowMs: NOW_MS,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain("401");
      expect(result.reason).not.toContain(FAKE_KEY);
    }
    expect(urls).toHaveLength(1);
  });

  it("Telegram 401 -> bao token sai, khong chua token", async () => {
    const store = await configuredStore();
    const { fetchImpl } = mockFetch((url) => {
      if (url.includes("/getMe")) return { status: 401, body: { ok: false, error_code: 401 } };
      return okPayload(url);
    });
    const result = await testProviderConnection("Telegram", store, { fetchImpl });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain("401");
      expect(result.reason).not.toContain(FAKE_BOT_TOKEN);
    }
  });

  it("fetch treo qua timeout -> bao het thoi gian, khong treo test", async () => {
    const store = await configuredStore();
    const hanging = (async () => new Promise<Response>(() => undefined)) as unknown as typeof fetch;
    const result = await testProviderConnection("FRED", store, {
      fetchImpl: hanging,
      timeoutMs: 10,
    });
    expect(result).toEqual({
      ok: false,
      reason: "Hết thời gian chờ (10 giây) — kiểm tra mạng rồi thử lại",
    });
  });
});

describe("testProviderConnection — duong Rust khi chay trong Tauri (HOTFIX #2, CORS)", () => {
  /** Invoke mock: tra JSON theo URL trong req, ghi lai moi lan goi. */
  function mockInvoke(): {
    invokeFn: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    calls: Array<{ cmd: string; url: string; method: string }>;
  } {
    const calls: Array<{ cmd: string; url: string; method: string }> = [];
    const invokeFn = async (cmd: string, args?: Record<string, unknown>): Promise<unknown> => {
      const req = (args?.req ?? {}) as { method?: string; url?: string };
      calls.push({ cmd, url: String(req.url ?? ""), method: String(req.method ?? "") });
      return { status: 200, body: JSON.stringify(okPayload(String(req.url ?? "")).body) };
    };
    return { invokeFn, calls };
  }

  it("AllTick + FRED qua http_fetch -> ok:true, khong dung fetch trinh duyet", async () => {
    const store = await configuredStore();
    for (const provider of ["AllTick", "FRED"] as const) {
      const { invokeFn, calls } = mockInvoke();
      const result = await testProviderConnection(provider, store, {
        isTauri: true,
        invokeFn,
        nowMs: NOW_MS,
      });
      expect(result).toMatchObject({ ok: true });
      expect(calls).toHaveLength(1);
      expect(calls[0]?.cmd).toBe("http_fetch");
      if (provider === "AllTick") expect(calls[0]?.url).toContain("quote.alltick.co");
      if (provider === "FRED") expect(calls[0]?.url).toContain("api.stlouisfed.org");
    }
  });

  it("ca 8 nhom deu di qua http_fetch khi isTauri:true", async () => {
    const store = await configuredStore();
    for (const provider of GROUPS) {
      const { invokeFn, calls } = mockInvoke();
      const result = await testProviderConnection(provider, store, {
        isTauri: true,
        invokeFn,
        nowMs: NOW_MS,
      });
      expect(result).toMatchObject({ ok: true });
      expect(calls).toHaveLength(1);
      expect(calls[0]?.cmd).toBe("http_fetch");
    }
  });

  it("fetchImpl tiem tuong minh duoc uu tien hon duong Rust", async () => {
    const store = await configuredStore();
    const { invokeFn, calls } = mockInvoke();
    const { fetchImpl } = mockFetch(okPayload);
    const result = await testProviderConnection("AllTick", store, {
      fetchImpl,
      isTauri: true,
      invokeFn,
      nowMs: NOW_MS,
    });
    expect(result).toMatchObject({ ok: true });
    expect(calls).toHaveLength(0);
  });

  it("invoke loi -> ok:false, ly do chung chung, khong lo key", async () => {
    const store = await configuredStore();
    const invokeFn = async (): Promise<unknown> => {
      throw new Error("host not allowed");
    };
    const result = await testProviderConnection("FRED", store, {
      isTauri: true,
      invokeFn,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("Không kết nối được — kiểm tra mạng rồi thử lại");
      expect(result.reason).not.toContain(FAKE_KEY);
    }
  });
});

describe("testProviderConnection — HOTFIX #3 (AllTick GOLD + 604)", () => {
  it("check AllTick gui ma GOLD trong body /v1/quote, khong phai XAUUSD", async () => {
    const store = await configuredStore();
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      return jsonResponse(200, {
        ret: 200,
        data: { tick_list: [{ code: "GOLD", tick_time: NOW_MS, price: 3652, volume: 0 }] },
      });
    }) as unknown as typeof fetch;
    const result = await testProviderConnection("AllTick", store, { fetchImpl, nowMs: NOW_MS });
    expect(result).toMatchObject({ ok: true });
    const body = JSON.parse(String(seen[0]?.init?.body ?? "{}")) as {
      data?: { symbol_list?: Array<{ code?: string }> };
    };
    expect(body.data?.symbol_list).toEqual([{ code: "GOLD" }]);
  });

  it("AllTick tra ret 604 -> bao ma chua duoc phep, KHONG bao loi may chu", async () => {
    const store = await configuredStore();
    const { fetchImpl } = mockFetch((url) => {
      if (url.includes("/v1/quote")) {
        return { status: 200, body: { ret: 604, msg: "code unauthorized" } };
      }
      return okPayload(url);
    });
    const result = await testProviderConnection("AllTick", store, { fetchImpl, nowMs: NOW_MS });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain("604");
      expect(result.reason).toContain("chưa được phép");
      expect(result.reason).not.toContain("Máy chủ nhà cung cấp lỗi");
    }
  });

  it("HTTP 500 that -> van bao loi may chu (nhanh >= 500 khong doi)", async () => {
    const store = await configuredStore();
    const { fetchImpl } = mockFetch((url) => {
      if (url.includes("/series/observations")) return { status: 500, body: {} };
      return okPayload(url);
    });
    const result = await testProviderConnection("FRED", store, { fetchImpl });
    expect(result).toEqual({
      ok: false,
      reason: "Máy chủ nhà cung cấp lỗi (HTTP 500) — thử lại sau",
    });
  });
});

describe("testProviderConnection — HOTFIX #3 addendum (FRED check limit=1)", () => {
  it("check FRED chi xin 1 quan sat moi nhat: limit=1 + sort_order=desc (khong xin toan bo lich su DGS10)", async () => {
    const store = await configuredStore();
    const { fetchImpl, urls } = mockFetch(okPayload);
    const result = await testProviderConnection("FRED", store, { fetchImpl });
    expect(result).toMatchObject({ ok: true });
    expect(urls).toHaveLength(1);
    const url = new URL(urls[0] ?? "");
    expect(url.searchParams.get("series_id")).toBe("DGS10");
    expect(url.searchParams.get("limit")).toBe("1");
    expect(url.searchParams.get("sort_order")).toBe("desc");
  });
});
