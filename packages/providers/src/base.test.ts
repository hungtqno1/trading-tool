import { describe, expect, it, vi } from "vitest";
import { createStatusSubject, fetchJson, HttpError, nextBackoffDelayMs } from "./base.js";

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
