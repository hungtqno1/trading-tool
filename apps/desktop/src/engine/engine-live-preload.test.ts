import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Candle, IMarketDataProvider, ObservableLike, ProviderStatus } from "@goldpulse/core";
import { createEngine, HISTORY_LOAD_FAILED_NOTE } from "./engine.js";
import { getCredentialStore } from "../credentials/tauriCredentialStore.js";
import { useAppStore } from "../store.js";

/**
 * Tat wasm sql.js trong test nay: engine live (window gia Tauri) goi
 * initStorage -> openDesktopStorage thay isTauri=true nen thu tai
 * wasm; file wasm khong ton tai trong Node nen Emscripten nem
 * unhandled rejection. Mock initSqlJs throw loi thuong ->
 * openDesktopStorage bat duoc va fallback bo nho nhu thiet ke (khong
 * anh huong logic test).
 */
vi.mock("sql.js", () => ({
  default: async () => {
    throw new Error("sql.js wasm disabled in test");
  },
}));

/**
 * Live preload 5000 nen M1 khi start symbol + note khi loi (HOTFIX #2
 * bo sung, ADR-0032).
 *
 * Engine chay live khi co window.__TAURI_INTERNALS__ (isTauri() o
 * engine.ts) — file nay gia lap window Tauri that. Key Twelve Data
 * gia duoc nhap vao CredentialStore (bo nho phien, khong goi mang):
 * backend Tauri that khong co trong Node nen LazyCredentialStore
 * fallback bo nho sau khi invoke that bai. hub.start duoc spy de
 * khong goi mang (TwelveDataProvider that chi duoc tao, khong
 * connect); phan note thi goi hub.start that voi provider gia co
 * history() luon throw.
 */

const FAKE_KEY = "FAKE-TWELVE-DATA-KEY-0002";

/** Provider gia: connect/serverTime OK, history() luon throw. */
class FailingHistoryProvider implements IMarketDataProvider {
  readonly id = "failing-history";

  get status$(): ObservableLike<ProviderStatus> {
    return { subscribe: () => () => undefined };
  }

  async symbols(): Promise<string[]> {
    return ["XAUUSD"];
  }

  async connect(): Promise<void> {}

  subscribe(): () => void {
    return () => undefined;
  }

  async history(): Promise<Candle[]> {
    throw new Error("fake history loi");
  }

  async serverTime(): Promise<number> {
    return Date.now();
  }
}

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

describe("engine live: preload lich su + note khi loi (ADR-0032)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(async () => {
    await getCredentialStore()
      .delete("twelvedata")
      .catch(() => undefined);
    restoreWindow();
  });

  it("startSymbol live truyen preloadHistory: true; loi history thi note 'chua tai duoc lich su'", async () => {
    mockTauriWindow();
    await getCredentialStore().set("twelvedata", FAKE_KEY);
    const engine = createEngine();

    // 1. Live start truyen preloadHistory: true (spy de khong goi mang).
    const startSpy = vi.spyOn(engine.hub, "start").mockImplementation(async () => undefined);
    await vi.advanceTimersByTimeAsync(100);
    expect(startSpy).toHaveBeenCalled();
    for (const call of startSpy.mock.calls) {
      // V11-1b (D-27/D-26): startSymbol truyen them m1Count + seed M1/HTF
      // doc tu store; store trong test nay rong nen seed la mang rong.
      expect(call[2]).toMatchObject({ preloadHistory: true, m1Count: 5000 });
      expect(call[2]?.seededM1).toEqual([]);
      expect(call[2]?.seededHtf).toEqual({ H1: [], H4: [], D1: [] });
    }
    startSpy.mockRestore();

    // 2. Preload that bai that (hub.start that + provider gia): hub van
    // chay, danh dau historyFailed; timer 1s cua engine lam moi trang
    // thai nguon -> note phai bao ro, khong im lang.
    await engine.hub.start("XAUUSD", new FailingHistoryProvider(), {
      preloadHistory: true,
    });
    expect(engine.hub.getSourceState("XAUUSD").historyFailed).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    const state = useAppStore.getState().sourceStates["XAUUSD"];
    expect(state?.note).toBe(HISTORY_LOAD_FAILED_NOTE);
    engine.dispose();
  });
});
