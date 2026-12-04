import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createEngine, type EngineHandle } from "./engine.js";
import { useAppStore } from "../store.js";

/**
 * Decision Panel V11-3 §4.2 — buildDecisionPanelView() qua engine demo
 * (du lieu that tu MemoryReplayProvider, khong can key, khong goi mang).
 * Kiem: WAIT + du lieu that (chat luong, warm-up, credit, rui ro, spec,
 * canh bao dieu kien) — khong diem so, khong MUA/BAN, khong Trade Plan.
 */
vi.mock("sql.js", () => ({
  default: async () => {
    throw new Error("sql.js wasm disabled in test");
  },
}));

describe("engine V11-3 — buildDecisionPanelView (demo)", () => {
  let engine: EngineHandle;
  let fetchCalls = 0;

  beforeAll(async () => {
    vi.useFakeTimers();
    // Thu Tu — vang mo cua (panel bao marketClosed = false).
    vi.setSystemTime(Date.UTC(2026, 11, 9, 12, 0, 0));
    // Khong mock window Tauri -> mode demo. Dem fetch de chac demo
    // khong goi mang.
    vi.stubGlobal("fetch", () => {
      fetchCalls++;
      throw new Error("demo khong duoc goi fetch");
    });
    useAppStore.getState().setCellSymbol("c1", "XAGUSD");
    useAppStore.getState().setCellTimeframe("c1", "M1");
    engine = createEngine();
    // Stream ~10s: 12ms/tick, 4 tick/nen -> ~200 nen M1.
    await vi.advanceTimersByTimeAsync(10_000);
  });

  afterAll(() => {
    engine.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("demo khong goi mang; panel INSUFFICIENT_DATA (demo chua du warm-up), gia that, nguon Demo, khung M1", () => {
    expect(fetchCalls).toBe(0);
    const view = engine.buildDecisionPanelView("XAGUSD");
    expect(view.symbol).toBe("XAGUSD");
    // V11-4b (D-56): fixture demo chi co ~200 nen M1, warm-up H1/H4/D1 = 0
    // nen dong -> warmupReady=false -> INSUFFICIENT_DATA (hien nhu WAIT
    // kem ly do), khong co diem so. Day la hanh vi dung, khong phai loi.
    expect(view.decision).toBe("INSUFFICIENT_DATA");
    expect(view.buyScore).toBeNull();
    expect(view.sellScore).toBeNull();
    expect(view.running).toBe(true);
    expect(view.entryTimeframe).toBe("M1");
    expect(view.price).not.toBeNull();
    expect(typeof view.price).toBe("number");
    expect(view.sourceLabel).toBe("Demo");
    expect(view.marketClosed).toBe(false);
  });

  it("chat luong du lieu + fingerprint + warm-up co so that", () => {
    const view = engine.buildDecisionPanelView("XAGUSD");
    expect(view.dataQuality).not.toBeNull();
    expect(view.dataQuality?.provider).toBe("memory-replay");
    expect(view.fingerprint).not.toBeNull();
    expect(view.fingerprint?.candleCount).toBeGreaterThan(0);
    expect(view.fingerprint?.fromTs).toBeLessThan(view.fingerprint?.toTs ?? 0);
    for (const w of view.warmup) {
      expect(["H1", "H4", "D1"]).toContain(w.tf);
      expect(w.required).toBe(600);
      expect(w.closedCount).toBe(0);
      expect(w.ready).toBe(false);
      expect(w.failed).toBe(false);
    }
  });

  it("volume: kind unknown (demo), OBV/MFI null vi nen demo khong co volumeKind dung duoc, CMF luon null (D-24)", () => {
    const view = engine.buildDecisionPanelView("XAGUSD");
    expect(view.volume).not.toBeNull();
    expect(view.volume?.kind).toBe("unknown");
    expect(view.volume?.lastVolume).toBe(0);
    expect(view.volume?.zeroVolumeShare).toBe(0);
    expect(view.volume?.unusable).toBe(false);
    // Nen demo khong mang volumeKind -> candleVolumeKind = "unknown" ->
    // isVolumeValueUsable = false -> OBV/MFI tra null (hien "Không khả
    // dụng", R5 §2.3). Nen live Twelve Data mang kind "tick" thi co so.
    expect(view.volume?.obv).toBeNull();
    expect(view.volume?.mfi).toBeNull();
    expect(view.volume?.cmf).toBeNull();
  });

  it("credit: khong key, chua dung, poll bac chua chay (demo khong poll)", () => {
    const view = engine.buildDecisionPanelView("XAGUSD");
    expect(view.credit.hasKey).toBe(false);
    expect(view.credit.used).toBe(0);
    expect(view.credit.cap).toBe(800);
    expect(view.credit.exceeded).toBe(false);
    expect(view.credit.silverPoll.lastPollAtMs).toBeNull();
    expect(view.credit.silverPoll.nextPollAtMs).toBeNull();
    expect(view.credit.silverPoll.stoppedReason).toBe("none");
  });

  it("rui ro GD8: policy PAPER mac dinh (D-2: 0,5%); spec chua co; khong canh bao dieu kien", () => {
    const view = engine.buildDecisionPanelView("XAGUSD");
    expect(view.risk).not.toBeNull();
    expect(view.risk?.riskPct).toBe(0.005);
    expect(view.risk?.dailyLossLimitPct).toBe(0.02);
    expect(view.risk?.maxOpenPositions).toBe(3);
    expect(view.risk?.newsPauseMin).toBe(15);
    expect(view.risk?.killSwitchOn).toBe(false);
    expect(view.contractSpec.present).toBe(false);
    expect(view.contractSpec.source).toBeNull();
    expect(view.contractSpec.verifiedByUser).toBe(false);
    expect(view.conditionAlerts).toEqual([]);
  });
});
