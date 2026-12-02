import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AlertRule } from "@goldpulse/alerts";
import { createEngine } from "./engine.js";
import { countRunningAlerts, useAppStore } from "../store.js";

/**
 * Tich hop AlertEngine that tren replay demo (GD4 — tich hop, ADR-0016).
 *
 * Demo nay phat 4 tick/nen M1 (ohlcTicks, trai +0/+15/+30/+45s trong phut).
 *
 * V11-3b (D-41, mo rong D-36): danh gia canh bao TAM DUNG tren ma o
 * nguon demo — ap cho ca che do Demo toan cuc VA ma demo trong mode ready
 * (1 luat duy nhat theo nguon tung ma). Test nay khang dinh: du tick demo
 * chay that, rule gia khong PRE/CONFIRM, khong log, khong gui kenh nao;
 * rule o IDLE; ghi chu nguon bao "Canh bao tam dung (du lieu demo)".
 * Co che PRE/CONFIRM van duoc chung minh o alert-wiring.test.ts (gate
 * rieng, khong bi anh huong boi D-41).
 * Mot test duy nhat vi createEngine() la singleton: dispose xong khong
 * tao lai duoc trong cung file test.
 */
describe("alert runtime tren demo replay (GD4 tich hop, D-41)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("rule gia tren ma demo bi tam dung: khong PRE/CONFIRM, o IDLE", async () => {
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

    // ~500 ms gia lap = ~40 tick (12 ms/tick) = ~10 nen M1: truoc D-41
    // du cho vai cap PRE -> CONFIRM; nay gate D-41 phai chan het.
    await vi.advanceTimersByTimeAsync(500);

    const fired = useAppStore.getState();
    // Tick demo da chay that (co nen) nhung khong co event nao.
    expect(engine.candles("XAUUSD", 1).length).toBeGreaterThan(5);
    expect(fired.alertLog.filter((e) => e.ruleId === rule.id)).toHaveLength(0);
    expect(fired.activeAlerts.filter((e) => e.ruleId === rule.id)).toHaveLength(0);
    expect(fired.alertStates[rule.id]).toBe("IDLE");
    expect(countRunningAlerts(fired)).toBe(0);
    // Ghi chu nguon demo bao ro tam dung canh bao (D-41).
    expect(fired.sourceStates["XAUUSD"]?.note).toContain("Cảnh báo tạm dừng (dữ liệu demo)");

    // Cung vay voi khung M9 (khung vao lenh mac dinh cua cell).
    const ruleM9: AlertRule = {
      ...rule,
      id: "alert-test-price-m9",
      name: "Test — canh bao gia XAUUSD M9",
      timeframe: "M9",
    };
    useAppStore.getState().addAlertRule(ruleM9);
    await vi.advanceTimersByTimeAsync(1000);
    const afterM9 = useAppStore.getState();
    expect(afterM9.alertLog.filter((e) => e.ruleId === ruleM9.id)).toHaveLength(0);
    expect(afterM9.alertStates[ruleM9.id]).toBe("IDLE");
    expect(countRunningAlerts(afterM9)).toBe(0);

    // Tat ca rule: van IDLE, dem ve 0.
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
