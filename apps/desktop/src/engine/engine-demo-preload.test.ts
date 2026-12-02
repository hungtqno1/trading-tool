import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEngine } from "./engine.js";

/**
 * Demo replay KHONG preload lich su (HOTFIX #2 bo sung, ADR-0032):
 * engine truyen preloadHistory: false cho hub.start o che do demo —
 * tick replay tu dung nen; preload se lam tick cho phut da co trong
 * lich su bi bo qua vi "tre" (xem ghi chu preloadHistory o
 * market-data-hub.ts).
 */
describe("engine demo: khong preload lich su (ADR-0032)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("startSymbol demo truyen preloadHistory: false cho hub.start", async () => {
    const engine = createEngine();
    const startSpy = vi.spyOn(engine.hub, "start").mockImplementation(async () => undefined);
    await vi.advanceTimersByTimeAsync(100);
    expect(startSpy).toHaveBeenCalled();
    for (const call of startSpy.mock.calls) {
      // V11-1b (D-27/D-26): startSymbol truyen them m1Count + seed;
      // demo khong doc store nen seed la undefined.
      expect(call[2]).toMatchObject({ preloadHistory: false, m1Count: 5000 });
      expect(call[2]?.seededM1).toBeUndefined();
      expect(call[2]?.seededHtf).toBeUndefined();
    }
    engine.dispose();
  });
});
