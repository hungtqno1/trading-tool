import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createEngine, type EngineHandle } from "./engine.js";
import { useAppStore } from "../store.js";

/**
 * Bug 1 (Founder, v0.2.1): click sang Demo -> app do, khong chon duoc tab
 * khac. Nguyen nhan: replay demo phat 83 tick/giay; moi tick chay
 * setWatchTick + notifyCandlesChanged (-> ChartCell setCandles + re-render),
 * moi nen dong (~21 nen/giay) chay refreshDecisionPanels + setDecisionPanel
 * -> RightPanel (subscribe ca store, khong selector) + ChartCell re-render
 * lien tuc, bao hoa main thread (xem ADR-0055).
 *
 * Test nay chung minh fix: trong 10 giay replay demo, so lan cap nhat
 * UI phai o muc hien thi duoc (khong phai muc tick/nen) — neu bo 3
 * throttle (engine.ts) thi test FAIL (xem so lieu trong assert).
 */
vi.mock("sql.js", () => ({
  default: async () => {
    throw new Error("sql.js wasm disabled in test");
  },
}));

async function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`TIMEOUT ${ms}ms: ${label}`)), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

describe("Bug 1: demo replay khong bao hoa UI", () => {
  let engine: EngineHandle;

  beforeAll(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 9, 12, 0, 0));
    vi.stubGlobal("fetch", () => {
      throw new Error("khong duoc goi fetch");
    });
    const ls = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => ls.get(k) ?? null,
      setItem: (k: string, v: string) => {
        ls.set(k, v);
      },
      removeItem: (k: string) => {
        ls.delete(k);
      },
      clear: () => {
        ls.clear();
      },
    });
    localStorage.setItem("goldpulse.sourcemode", "ready");
    useAppStore.getState().setSourceMode("ready");
    useAppStore.getState().setCellSymbol("c1", "XAUUSD");
    useAppStore.getState().setCellTimeframe("c1", "M15");
    engine = createEngine();
    await vi.advanceTimersByTimeAsync(2000);
    const p = engine.setSourceMode("demo");
    await vi.advanceTimersByTimeAsync(5000);
    await withTimeout(p, 20000, "setSourceMode(demo)");
    expect(useAppStore.getState().sourceMode).toBe("demo");
  });

  afterAll(() => {
    engine.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("10s replay: Decision Panel <= 30 lan, watchlist <= 70 lan, onCandlesChanged <= 130 lan", async () => {
    let decisionChanges = 0;
    let watchlistChanges = 0;
    let candlesChanged = 0;
    let prevPanels = useAppStore.getState().decisionPanels;
    let prevWatch = useAppStore.getState().watchlist;
    const unsub = useAppStore.subscribe((s) => {
      if (s.decisionPanels !== prevPanels) {
        prevPanels = s.decisionPanels;
        decisionChanges += 1;
      }
      if (s.watchlist !== prevWatch) {
        prevWatch = s.watchlist;
        watchlistChanges += 1;
      }
    });
    const off = engine.onCandlesChanged(() => {
      candlesChanged += 1;
    });
    try {
      await vi.advanceTimersByTimeAsync(10_000);
    } finally {
      unsub();
      off();
    }
    // Replay that chay: neu = 0 thi test vo nghia.
    expect(engine.candles("XAUUSD", 1).length).toBeGreaterThan(0);
    // Truoc fix: ~218 refresh Decision (21 nen/giay + timer 1s),
    // ~830 setWatchTick, ~1042 onCandlesChanged trong 10 giay
    // (830 tick + ~210 emit do nen dong).
    expect(decisionChanges).toBeLessThanOrEqual(30);
    expect(watchlistChanges).toBeLessThanOrEqual(70);
    expect(candlesChanged).toBeLessThanOrEqual(130);
  });

  it("chuyen demo -> ready -> demo van resolve (khong treo promise)", async () => {
    for (const m of ["ready", "demo"] as const) {
      const p = engine.setSourceMode(m);
      await vi.advanceTimersByTimeAsync(5000);
      await withTimeout(p, 20000, `setSourceMode(${m})`);
      expect(useAppStore.getState().sourceMode).toBe(m);
    }
  });
});
