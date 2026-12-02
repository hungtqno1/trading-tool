import { afterAll, describe, expect, it, vi } from "vitest";
import type { Candle } from "@goldpulse/core";
import { createEngine } from "./engine.js";
import { getCredentialStore } from "../credentials/tauriCredentialStore.js";

/**
 * Warm-start engine (V11-1b D-27): startSymbol live doc store truoc
 * roi seed Hub (M1 + HTF 600 nen/khung), chi va duoi.
 *
 * File rieng (khong gop vao engine-live-preload.test.ts) vi
 * createEngine() la SINGLETON — file kia da tao + dispose engine,
 * test moi trong cung file se nhan lai instance da dispose
 * (startSymbol tra ngay khi disposed) nen khong test duoc.
 *
 * Tat wasm sql.js nhu file kia: openDesktopStorage bat loi va
 * fallback bo nho. Cho initStorage mo xong bang dong ho that
 * (poll toi da 5s) vi dynamic import wasm khong xong trong
 * 100ms fake timer.
 */
vi.mock("sql.js", () => ({
  default: async () => {
    throw new Error("sql.js wasm disabled in test");
  },
}));

const FAKE_KEY = "FAKE-TWELVE-DATA-KEY-0002";

const originalWindowDesc = Object.getOwnPropertyDescriptor(globalThis, "window");

function mockTauriWindow(): void {
  Object.defineProperty(globalThis, "window", {
    value: { __TAURI_INTERNALS__: {} },
    configurable: true,
    writable: true,
  });
}

function restoreWindow(): void {
  if (originalWindowDesc) {
    Object.defineProperty(globalThis, "window", originalWindowDesc);
  } else {
    delete (globalThis as { window?: unknown }).window;
  }
}

describe("engine live: warm-start doc store truoc (V11-1b D-27)", () => {
  afterAll(async () => {
    await getCredentialStore()
      .delete("twelvedata")
      .catch(() => undefined);
    restoreWindow();
  });

  it("startSymbol live seed M1 + HTF tu store vao hub.start; demo khong doc store", async () => {
    mockTauriWindow();
    await getCredentialStore().set("twelvedata", FAKE_KEY);
    const engine = createEngine();
    const startSpy = vi.spyOn(engine.hub, "start").mockImplementation(async () => undefined);

    // Doi initStorage mo xong (fallback bo nho) — dung dong ho that.
    vi.useRealTimers();
    const internals = engine as unknown as {
      candleStore: { save(symbol: string, candles: Candle[]): void };
      storage: {
        htf: { save(symbol: string, provider: string, tf: string, candles: Candle[]): void };
      } | null;
    };
    for (let i = 0; i < 100 && internals.storage === null; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(internals.storage).not.toBeNull();

    // Seed store: M1 5 nen + H1 3 nen (kho bo nho fallback).
    const nowMs = Date.now();
    const m1Seed: Candle[] = Array.from({ length: 5 }, (_, i) => ({
      ts: nowMs - (5 - i) * 60_000,
      o: 4000 + i,
      h: 4001 + i,
      l: 3999 + i,
      c: 4000 + i,
      v: 1,
      closed: true,
    }));
    internals.candleStore.save("XAUUSD", m1Seed);
    const h1Seed: Candle[] = Array.from({ length: 3 }, (_, i) => ({
      ts: nowMs - (3 - i) * 3_600_000,
      o: 4000 + i,
      h: 4005 + i,
      l: 3995 + i,
      c: 4000 + i,
      v: 10,
      closed: true,
    }));
    internals.storage?.htf.save("XAUUSD", "twelvedata", "H1", h1Seed);

    // Auto-start luc khoi tao da dua XAUUSD vao running (hub.start da
    // mock) — stop truoc de startSymbol goi lai hub.start voi seed moi.
    engine.stopSymbol("XAUUSD");
    startSpy.mockClear();
    await engine.startSymbol("XAUUSD");
    expect(startSpy).toHaveBeenCalledTimes(1);
    const opts = startSpy.mock.calls[0]?.[2];
    expect(opts).toMatchObject({ preloadHistory: true, m1Count: 5000 });
    expect(opts?.seededM1).toHaveLength(5);
    expect(opts?.seededM1?.[0]?.ts).toBe(m1Seed[0]?.ts);
    expect(opts?.seededHtf?.H1).toHaveLength(3);
    expect(opts?.seededHtf?.H1?.[0]?.ts).toBe(h1Seed[0]?.ts);
    expect(opts?.seededHtf?.H4).toEqual([]);
    expect(opts?.seededHtf?.D1).toEqual([]);
    startSpy.mockRestore();
    engine.dispose();
  });
});
