import { describe, expect, it, vi } from "vitest";
import { CreditQueue } from "@goldpulse/core";
import {
  createStatusSubject,
  createThrottledFetch,
  fetchJson,
  HttpError,
  nextBackoffDelayMs,
} from "./base.js";

function jsonResponse(status: number, body: unknown, retryAfter?: string): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name === "Retry-After" ? (retryAfter ?? null) : null) },
    json: async () => body,
  } as unknown as Response;
}

describe("createStatusSubject", () => {
  it("emit den moi subscriber; unsubscribe dung nhan", () => {
    const { status$, emit, current } = createStatusSubject("down");
    expect(current()).toBe("down");
    const fn = vi.fn();
    const off = status$.subscribe(fn);
    emit("connected");
    expect(fn).toHaveBeenCalledWith("connected");
    expect(current()).toBe("connected");
    off();
    emit("down");
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("nextBackoffDelayMs", () => {
  it("1s, 2s, 4s, 8s, 16s roi tran 30s", () => {
    expect(nextBackoffDelayMs(0)).toBe(1000);
    expect(nextBackoffDelayMs(1)).toBe(2000);
    expect(nextBackoffDelayMs(2)).toBe(4000);
    expect(nextBackoffDelayMs(3)).toBe(8000);
    expect(nextBackoffDelayMs(4)).toBe(16_000);
    expect(nextBackoffDelayMs(5)).toBe(30_000);
    expect(nextBackoffDelayMs(10)).toBe(30_000);
  });

  it("attempt am coi nhu 0", () => {
    expect(nextBackoffDelayMs(-3)).toBe(1000);
  });
});

describe("HttpError", () => {
  it("giu status, name la HttpError", () => {
    const err = new HttpError(429, "Request failed with status 429");
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("HttpError");
    expect(err.status).toBe(429);
    expect(err.message).toBe("Request failed with status 429");
  });
});

describe("fetchJson", () => {
  it("tra JSON khi 2xx", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { serverTime: 123 }));
    await expect(
      fetchJson(fetchImpl as unknown as typeof fetch, "https://example.test/time"),
    ).resolves.toEqual({
      serverTime: 123,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("404 throw HttpError ngay, khong retry, message khong kem URL", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(404, { msg: "no" }));
    const url = "https://example.test/secret?apikey=SHOULD-NOT-LEAK";
    await expect(fetchJson(fetchImpl as unknown as typeof fetch, url)).rejects.toMatchObject({
      name: "HttpError",
      status: 404,
    });
    try {
      await fetchJson(fetchImpl as unknown as typeof fetch, url);
      expect.unreachable();
    } catch (err) {
      expect((err as Error).message).not.toContain("SHOULD-NOT-LEAK");
      expect((err as Error).message).not.toContain("example.test");
    }
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("429 roi 200 thi retry thanh cong", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(429, {}, "0"))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    await expect(
      fetchJson(fetchImpl as unknown as typeof fetch, "https://example.test/x"),
    ).resolves.toEqual({
      ok: true,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("500 het retry thi throw HttpError 500", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(500, {}));
    await expect(
      fetchJson(fetchImpl as unknown as typeof fetch, "https://example.test/x", undefined, {
        retries: 1,
      }),
    ).rejects.toMatchObject({ name: "HttpError", status: 500 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("loi mang thi retry roi throw loi goc khi het retry", async () => {
    const boom = new Error("network down");
    const fetchImpl = vi.fn(async () => {
      throw boom;
    });
    await expect(
      fetchJson(fetchImpl as unknown as typeof fetch, "https://example.test/x", undefined, {
        retries: 1,
      }),
    ).rejects.toBe(boom);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("fetchJson — onResponse hook (V11-1b §6.2, M7)", () => {
  it("goi onResponse voi response khi 2xx, truoc khi parse JSON", async () => {
    const res = jsonResponse(200, { serverTime: 123 });
    const fetchImpl = vi.fn(async () => res);
    const seen: Response[] = [];
    const out = await fetchJson(
      fetchImpl as unknown as typeof fetch,
      "https://example.test/x",
      undefined,
      {
        onResponse: (r) => seen.push(r),
      },
    );
    expect(out).toEqual({ serverTime: 123 });
    expect(seen).toEqual([res]);
  });

  it("khong goi onResponse khi loi HTTP (404)", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(404, { msg: "no" }));
    const seen: Response[] = [];
    await expect(
      fetchJson(fetchImpl as unknown as typeof fetch, "https://example.test/x", undefined, {
        onResponse: (r) => seen.push(r),
      }),
    ).rejects.toMatchObject({ name: "HttpError", status: 404 });
    expect(seen).toEqual([]);
  });
});

describe("fetchJson — P1b: giu message loi API (D-55)", () => {
  const TWELVE_DATA_PLAN_404_BODY = {
    code: 404,
    message:
      "This symbol is available starting with the Grow or Venture plan. Consider upgrading now at https://twelvedata.com/pricing",
    status: "error",
  };

  it("404 + body loi Twelve Data -> message dung bang message do, khong retry", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(404, TWELVE_DATA_PLAN_404_BODY));
    const err = await fetchJson(
      fetchImpl as unknown as typeof fetch,
      "https://example.test/quote",
    ).catch((e: unknown) => e);
    expect(err).toMatchObject({ name: "HttpError", status: 404 });
    expect((err as Error).message).toBe(TWELVE_DATA_PLAN_404_BODY.message);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("404 + body khong co message -> roi ve chuoi chung chung", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(404, { msg: "no" }));
    const err = await fetchJson(
      fetchImpl as unknown as typeof fetch,
      "https://example.test/quote",
    ).catch((e: unknown) => e);
    expect(err).toMatchObject({ name: "HttpError", status: 404 });
    expect((err as Error).message).toBe("Request failed with status 404");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("404 + body khong phai JSON -> roi ve chuoi chung chung", async () => {
    const badJson = {
      ok: false,
      status: 404,
      headers: { get: () => null },
      json: async () => {
        throw new Error("not json");
      },
    } as unknown as Response;
    const fetchImpl = vi.fn(async () => badJson);
    const err = await fetchJson(
      fetchImpl as unknown as typeof fetch,
      "https://example.test/quote",
    ).catch((e: unknown) => e);
    expect(err).toMatchObject({ name: "HttpError", status: 404 });
    expect((err as Error).message).toBe("Request failed with status 404");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("404 + message rong / toan khoang trang -> roi ve chuoi chung chung", async () => {
    for (const message of ["", "   "]) {
      const fetchImpl = vi.fn(async () =>
        jsonResponse(404, { code: 404, message, status: "error" }),
      );
      const err = await fetchJson(
        fetchImpl as unknown as typeof fetch,
        "https://example.test/quote",
      ).catch((e: unknown) => e);
      expect(err).toMatchObject({ name: "HttpError", status: 404 });
      expect((err as Error).message).toBe("Request failed with status 404");
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
  });

  it("500 het retry + body co message -> message tu body duoc giu", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(500, { code: 500, message: "Internal error", status: "error" }),
    );
    const err = await fetchJson(
      fetchImpl as unknown as typeof fetch,
      "https://example.test/x",
      undefined,
      {
        retries: 1,
      },
    ).catch((e: unknown) => e);
    expect(err).toMatchObject({ name: "HttpError", status: 500 });
    expect((err as Error).message).toBe("Internal error");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("onResponse van khong goi khi loi co message trong body", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(404, TWELVE_DATA_PLAN_404_BODY));
    const seen: Response[] = [];
    await expect(
      fetchJson(fetchImpl as unknown as typeof fetch, "https://example.test/x", undefined, {
        onResponse: (r) => seen.push(r),
      }),
    ).rejects.toMatchObject({ name: "HttpError", status: 404 });
    expect(seen).toEqual([]);
  });

  it("message khong kem URL du body co message", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(404, TWELVE_DATA_PLAN_404_BODY));
    const url = "https://example.test/secret?apikey=SHOULD-NOT-LEAK";
    const err = await fetchJson(fetchImpl as unknown as typeof fetch, url).catch((e: unknown) => e);
    expect((err as Error).message).toBe(TWELVE_DATA_PLAN_404_BODY.message);
    expect((err as Error).message).not.toContain("SHOULD-NOT-LEAK");
    expect((err as Error).message).not.toContain("example.test/secret");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("createThrottledFetch (V11-1b §5.1, D-29)", () => {
  it("8 request dau qua ngay; request thu 9 cho moc cu nhat het han cua so 60s (dong ho gia)", async () => {
    let nowMs = 0;
    const sleeps: number[] = [];
    const queue = new CreditQueue(
      { creditsPerMinute: 8 },
      {
        now: () => nowMs,
        sleep: async (ms: number) => {
          sleeps.push(ms);
          nowMs += ms;
        },
      },
    );
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return jsonResponse(200, { ok: true });
    }) as unknown as typeof fetch;
    const throttled = createThrottledFetch(fetchImpl, queue, 1);
    for (let i = 0; i < 9; i++) {
      await throttled("https://example.test/x");
    }
    expect(calls).toBe(9);
    expect(sleeps).toEqual([60_000]);
    expect(nowMs).toBe(60_000);
  });

  it("creditsPerRequest = 2: 4 request day cua so; request thu 5 cho 60s", async () => {
    let nowMs = 0;
    const sleeps: number[] = [];
    const queue = new CreditQueue(
      { creditsPerMinute: 8 },
      {
        now: () => nowMs,
        sleep: async (ms: number) => {
          sleeps.push(ms);
          nowMs += ms;
        },
      },
    );
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return jsonResponse(200, { ok: true });
    }) as unknown as typeof fetch;
    const throttled = createThrottledFetch(fetchImpl, queue, 2);
    for (let i = 0; i < 5; i++) {
      await throttled("https://example.test/x");
    }
    expect(calls).toBe(5);
    // Day 8 credit sau 4 call luc t=0; call 5 cho moc t=0 het han.
    expect(sleeps).toEqual([60_000]);
  });
});
