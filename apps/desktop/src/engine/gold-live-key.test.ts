import { describe, expect, it } from "vitest";
import { TwelveDataProvider } from "@goldpulse/providers/src/twelvedata.js";
import {
  createApiKeyStore,
  InMemoryCredentialStore,
} from "@goldpulse/providers/src/credentials.js";

/**
 * Vàng live sau khi nhập key Twelve Data — Giai đoạn 5, nhóm D.
 *
 * Chứng minh bằng mock store + mock fetch (KHÔNG dùng key thật, không
 * gọi mạng): có key giả trong CredentialStore thì TwelveDataProvider
 * connect()/history()/serverTime() chạy được (đường live mở); không có
 * key thì mọi thao tác mạng đều throw lỗi "chưa cấu hình" rõ ràng —
 * đúng trạng thái đỏ + note thiếu key mà engine hiển thị trước GĐ5.
 * Engine nối store này vào provider thật ở engine.ts (startSymbol /
 * createProvider) và hub.start() gọi connect() + serverTime() y như
 * các test dưới đây.
 */

const FAKE_KEY = "FAKE-TWELVE-DATA-KEY-0001";
const T0 = Date.UTC(2026, 10, 29, 0, 0, 0);

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
  } as unknown as Response;
}

function mockFetch(): typeof fetch {
  return (async (url: string) => {
    if (url.includes("time_series")) {
      return jsonResponse(200, {
        values: [
          {
            datetime: "2026-11-29 00:01:00",
            open: "2650",
            high: "2653",
            low: "2649",
            close: "2652",
            volume: "12",
          },
          {
            datetime: "2026-11-29 00:00:00",
            open: "2648",
            high: "2651",
            low: "2647",
            close: "2650",
            volume: "10",
          },
        ],
      });
    }
    if (url.includes("/quote")) {
      return jsonResponse(200, { datetime: "2026-11-29 00:01:00" });
    }
    return jsonResponse(404, {});
  }) as unknown as typeof fetch;
}

function makeProvider(store: InMemoryCredentialStore): TwelveDataProvider {
  return new TwelveDataProvider({
    apiKeyStore: createApiKeyStore(store),
    fetchImpl: mockFetch(),
    webSocketFactory: (() => {
      throw new Error("test nay khong mo WebSocket");
    }) as unknown as (url: string) => WebSocket,
  });
}

describe("vang live sau khi nhap key Twelve Data (GD5 nhom D, mock store)", () => {
  it("co key trong CredentialStore -> connect + history + serverTime chay duoc", async () => {
    const store = new InMemoryCredentialStore();
    await store.set("twelvedata", FAKE_KEY);
    const provider = makeProvider(store);

    await expect(provider.connect()).resolves.toBeUndefined();
    const candles = await provider.history("XAUUSD", "1m", T0, T0 + 60_000);
    expect(candles).toEqual([
      { ts: T0, o: 2648, h: 2651, l: 2647, c: 2650, v: 10, closed: true, volumeKind: "unknown" },
      {
        ts: T0 + 60_000,
        o: 2650,
        h: 2653,
        l: 2649,
        c: 2652,
        v: 12,
        closed: true,
        volumeKind: "unknown",
      },
    ]);
    // Buoc dong bo dong ho cua hub.start() (NFR-07) cung chay duoc.
    expect(await provider.serverTime()).toBe(T0 + 60_000);
  });

  it("khong co key -> moi thao tac mang deu bao thieu key (trang thai do)", async () => {
    const store = new InMemoryCredentialStore();
    const provider = makeProvider(store);
    await expect(provider.connect()).rejects.toThrow("Chua cau hinh API key Twelve Data");
    await expect(provider.history("XAUUSD", "1m", T0, T0 + 60_000)).rejects.toThrow(
      "Chua cau hinh API key Twelve Data",
    );
    await expect(provider.serverTime()).rejects.toThrow("Chua cau hinh API key Twelve Data");
  });

  it("xoa key sau khi nhap -> quay lai trang thai thieu key", async () => {
    const store = new InMemoryCredentialStore();
    await store.set("twelvedata", FAKE_KEY);
    const provider = makeProvider(store);
    await expect(provider.connect()).resolves.toBeUndefined();
    await store.delete("twelvedata");
    const fresh = makeProvider(store);
    await expect(fresh.connect()).rejects.toThrow("Chua cau hinh API key Twelve Data");
  });
});
