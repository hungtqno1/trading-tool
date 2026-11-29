import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AlertRule } from "@goldpulse/alerts";
import { createEngine } from "./engine.js";
import { countRunningAlerts, useAppStore } from "../store.js";

/**
 * Tich hop AlertEngine that tren replay demo (GD4 — tich hop, ADR-0016).
 *
 * Demo nay phat 4 tick/nen M1 (ohlcTicks, trai +0/+15/+30/+45s trong phut)
 * nen AlertEngine do duoc on dinh >= 3 tick + >= 3 giay trong cung 1 nen:
 * rule gia luon dung PRE o tick thu 3 cua nen roi CONFIRM o luc dong nen.
 * Day la hanh vi MOI thay cho gioi han cu o ADR-0015 muc 7 (1 tick/nen
 * thi chi len ARMED, log trong) — gioi han cu da duoc go bang cach bat
 * ohlcTicks o engine.createProvider() + trai thoi gian tick trong
 * MemoryReplayProvider (khong doi ngu nghia on dinh 3s/3 tick cua engine).
 *
 * Test nay khang dinh hanh vi demo that: co PRE + CONFIRM, log mang
 * symbol/side; tat rule thi ve IDLE.
 * Mot test duy nhat vi createEngine() la singleton: dispose xong khong
 * tao lai duoc trong cung file test.
 */
describe("alert runtime tren demo replay (GD4 tich hop)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("rule gia PRE roi CONFIRM tren demo; tat rule ve IDLE", async () => {
    const engine = createEngine();
    await vi.advanceTimersByTimeAsync(100);
    const rule: AlertRule = {
      id: "alert-test-price",
      name: "Test — canh bao gia XAUUSD",
      enabled: true,
      symbol: "XAUUSD",
      timeframe: "M1",
      side: "BUY",
      leadTimeSec: 60,
      stabilitySec: 3,
      logic: "AND",
      conditions: [{ left: "price", op: ">=", right: 1 }],
      channels: ["popup"],
      cooldownBars: 1,
    };
    useAppStore.getState().addAlertRule(rule);

    // ~500 ms gia lap = ~40 tick (12 ms/tick) = ~10 nen M1: du cho vai
    // cap PRE -> CONFIRM (moi cap cach nhau 2 nen do cooldown 1 nen).
    await vi.advanceTimersByTimeAsync(500);

    const fired = useAppStore.getState();
    const stages = fired.alertLog.map((e) => e.stage);
    expect(stages).toContain("PRE");
    expect(stages).toContain("CONFIRM");
    expect(fired.alertLog.length).toBeGreaterThanOrEqual(2);
    // Log denormalize symbol/side (tich hop GD4 muc 8).
    const preEntry = fired.alertLog.find((e) => e.stage === "PRE");
    expect(preEntry?.symbol).toBe("XAUUSD");
    expect(preEntry?.side).toBe("BUY");

    // Khung M9 mac dinh cua cell: PRE (lead time hieu dung 60s) roi
    // CONFIRM o luc dong nen M9. Nen M9 ke tiep dong trong toi da 9 phut
    // gia lap = 9 nen M1 x 4 tick x 12 ms ≈ 432 ms fake — poll tung 100 ms
    // toi khi thay CONFIRM (toi da 20 lan) thay vi advance 1 khoi lon
    // (30s fake = ~2500 tick, cham that khi chay full suite).
    const ruleM9: AlertRule = {
      ...rule,
      id: "alert-test-price-m9",
      name: "Test — canh bao gia XAUUSD M9",
      timeframe: "M9",
    };
    useAppStore.getState().addAlertRule(ruleM9);
    for (let i = 0; i < 20; i++) {
      const found = useAppStore
        .getState()
        .alertLog.some((e) => e.ruleId === ruleM9.id && e.stage === "CONFIRM");
      if (found) break;
      await vi.advanceTimersByTimeAsync(100);
    }
    const afterM9 = useAppStore.getState();
    const m9Stages = afterM9.alertLog.filter((e) => e.ruleId === ruleM9.id).map((e) => e.stage);
    expect(m9Stages).toContain("PRE");
    expect(m9Stages).toContain("CONFIRM");

    // Tat ca rule: may reset ve IDLE, dem ve 0.
    const s0 = useAppStore.getState();
    s0.setAlertRuleEnabled(rule.id, false);
    s0.setAlertRuleEnabled(ruleM9.id, false);
    await vi.advanceTimersByTimeAsync(1000);
    const after = useAppStore.getState();
    expect(after.alertStates[rule.id]).toBe("IDLE");
    expect(after.alertStates[ruleM9.id]).toBe("IDLE");
    expect(countRunningAlerts(after)).toBe(0);
    engine.dispose();
  }, 30_000);
});
