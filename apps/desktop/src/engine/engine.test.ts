import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IndicatorDef } from "@goldpulse/core";
import { computeIndicatorSeries, createIndicatorEngine, getDef } from "@goldpulse/indicators";
import { createEngine } from "./engine.js";
import { useAppStore } from "../store.js";

/**
 * Tich hop engine GD3 (duong du lieu chay that, khong phai mock Hub):
 * Engine demo -> MemoryReplayProvider (50 ms/nen) -> Hub -> candles M1/M9;
 * chi bao tang dan tren nen do khop tinh lai toan bo; store nhan dung
 * trang thai nguon demo. Khong test DOM (can browser that).
 */
describe("engine demo (tich hop GD3)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // Timeout 30s (khong phai mac dinh 5s): test replay tron 1 ngay
  // (1440 nen dong) trong 1 burst dong bo — duoi tai song song cua
  // full suite, VM dung chung CPU co the vuot 5s du test dung rieng
  // chi ~4s. Timeout nay chi chong treo, khong phai gioi han hieu
  // nang: chi phi / lan chay Decision do TC-35 (<= 100ms) quan ly.
  it("stream het fixture demo: M1 1440 nen, M9 160 nen, chi bao tang dan khop", async () => {
    const engine = createEngine();
    // Cho sync khoi dong (async) roi phat 10 giay: dang stream -> den xanh.
    await vi.advanceTimersByTimeAsync(100);
    // V11-3b (R3 §3.4): ban web (khong co Tauri) giu mac dinh demo —
    // mac dinh "ready" chi cho desktop lan chay dau.
    expect(useAppStore.getState().sourceMode).toBe("demo");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(engine.demoFinished()).toBe(false);
    const midState = useAppStore.getState().sourceStates["XAUUSD"];
    expect(midState?.note).toContain("demo");
    expect(midState?.light).toBe("green");
    expect(engine.candles("XAUUSD", 1).length).toBeGreaterThan(100);

    // Phat het 1440 nen (50 ms/nen): het fixture -> khong con tick moi -> den vang (cu).
    await vi.advanceTimersByTimeAsync(62_000);
    expect(engine.demoFinished()).toBe(true);

    const m1 = engine.candles("XAUUSD", 1);
    expect(m1).toHaveLength(1440);
    const m9 = engine.candles("XAUUSD", 9);
    expect(m9).toHaveLength(160);
    expect(m9[0]?.ts).toBe(m1[0]?.ts);
    expect(m9[159]?.ts).toBe(m1[1431]?.ts);

    // Chi bao tang dan tren nen M9 khop tinh lai toan bo.
    const def = getDef("sma") as IndicatorDef<Record<string, number | string>> | undefined;
    expect(def).toBeDefined();
    if (!def) return;
    const eng = createIndicatorEngine(def, def.defaults as Record<string, number | string>);
    const { points } = eng.advance(m9);
    expect(points).toEqual(
      computeIndicatorSeries(def, def.defaults as Record<string, number | string>, m9),
    );

    // Store nhan dung trang thai nguon demo (khong phai gia that).
    // Het fixture -> khong con tick moi -> den vang (du lieu cu, dung replay de phat lai).
    const state = useAppStore.getState().sourceStates["XAUUSD"];
    expect(state?.note).toContain("demo");
    expect(state?.light).toBe("yellow");
    engine.dispose();
  }, 30_000);
});
