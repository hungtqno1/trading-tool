import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AlertEvent, AlertLogEntry, AlertRule } from "@goldpulse/alerts";
import { ALERT_LOG_MAX, ALERT_RULES_KEY } from "./store.js";

/**
 * Slice canh bao GD4 trong store (nhom D): CRUD rule + persist qua
 * RuleStore cua nhom A, dinh nghia "dang chay", nhat ky 200 muc.
 * Store doc localStorage luc import nen moi test import lai module voi
 * localStorage stub moi (vi.resetModules + dynamic import).
 */

function makeRule(id: string, symbol = "XAUUSD"): AlertRule {
  return {
    id,
    name: `Test — ${symbol}`,
    enabled: true,
    symbol,
    timeframe: "M9",
    side: "BUY",
    leadTimeSec: 60,
    stabilitySec: 3,
    logic: "AND",
    conditions: [{ left: "price", op: ">=", right: 3600 }],
    channels: ["popup"],
    cooldownBars: 1,
  };
}

function makeEvent(id: string, ruleId: string, stage: "PRE" | "CONFIRM" | "CANCEL"): AlertEvent {
  return { id, ruleId, stage, barTs: 1000, firedAt: 2000, price: 3650, deliveredChannels: [] };
}

function makeLogEntry(id: string, ruleId: string): AlertLogEntry {
  return {
    id,
    ruleId,
    stage: "PRE",
    barTs: 1000,
    firedAt: 2000,
    price: 3650,
    deliveredChannels: ["popup"],
  };
}

describe("alert store slice (GD4 nhom D)", () => {
  let backing: Record<string, string>;

  beforeEach(() => {
    vi.resetModules();
    backing = {};
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => backing[k] ?? null,
      setItem: (k: string, v: string) => {
        backing[k] = v;
      },
      removeItem: (k: string) => {
        delete backing[k];
      },
      clear: () => {
        for (const k of Object.keys(backing)) delete backing[k];
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function freshStore() {
    return await import("./store.js");
  }

  it("add/update/remove rule + persist localStorage (chi rule, khong key)", async () => {
    const { useAppStore } = await freshStore();
    const s = () => useAppStore.getState();
    s().addAlertRule(makeRule("r1"));
    expect(s().rules).toHaveLength(1);
    expect(s().rules[0]?.enabled).toBe(true);
    expect(s().alertStates["r1"]).toBe("IDLE");

    const saved: unknown = JSON.parse(backing[ALERT_RULES_KEY] ?? "[]");
    expect(Array.isArray(saved)).toBe(true);
    if (Array.isArray(saved)) {
      expect(saved).toHaveLength(1);
      expect(JSON.stringify(saved)).not.toContain("botToken");
      expect(JSON.stringify(saved)).not.toContain("chatId");
    }

    s().updateAlertRule("r1", { side: "SELL" });
    expect(s().rules[0]?.side).toBe("SELL");
    // Khong doi duoc id qua patch.
    s().updateAlertRule("r1", { id: "khac" });
    expect(s().rules[0]?.id).toBe("r1");

    s().setAlertRuleEnabled("r1", false);
    expect(s().rules[0]?.enabled).toBe(false);

    // Nap lai module: rule khoi phuc tu localStorage qua RuleStore.
    const reloaded = await freshStore();
    expect(reloaded.useAppStore.getState().rules).toHaveLength(1);
    expect(reloaded.useAppStore.getState().rules[0]?.side).toBe("SELL");
    expect(reloaded.useAppStore.getState().rules[0]?.enabled).toBe(false);

    s().removeAlertRule("r1");
    expect(s().rules).toHaveLength(0);
    expect(s().alertStates["r1"]).toBeUndefined();
    expect(JSON.parse(backing[ALERT_RULES_KEY] ?? "[]")).toEqual([]);
  });

  it("dinh nghia 'dang chay': chi rule bat o ARMED/PRE_ALERT", async () => {
    const { countRunningAlerts, useAppStore } = await freshStore();
    const s = () => useAppStore.getState();
    s().addAlertRule(makeRule("r1"));
    s().addAlertRule(makeRule("r2", "BTCUSDT"));
    const count = () => countRunningAlerts(s());

    expect(count()).toBe(0); // IDLE khong tinh
    s().setAlertState("r1", "ARMED");
    expect(count()).toBe(1);
    s().setAlertState("r2", "PRE_ALERT");
    expect(count()).toBe(2);
    s().setAlertState("r1", "CONFIRMED");
    expect(count()).toBe(1);
    s().setAlertState("r2", "COOLDOWN");
    expect(count()).toBe(0);
    // Rule tat thi khong tinh du ARMED.
    s().setAlertState("r1", "ARMED");
    s().setAlertRuleEnabled("r1", false);
    expect(count()).toBe(0);
  });

  it("recordAlertEvent: activeAlerts giu PRE/CONFIRM moi nhat, CANCEL xoa", async () => {
    const { useAppStore } = await freshStore();
    const s = () => useAppStore.getState();
    s().addAlertRule(makeRule("r1"));

    s().recordAlertEvent(makeEvent("e1", "r1", "PRE"));
    expect(s().activeAlerts).toHaveLength(1);
    expect(s().activeAlerts[0]?.stage).toBe("PRE");

    s().recordAlertEvent(makeEvent("e2", "r1", "CONFIRM"));
    expect(s().activeAlerts).toHaveLength(1); // thay the PRE cung rule
    expect(s().activeAlerts[0]?.id).toBe("e2");

    s().recordAlertEvent(makeEvent("e3", "r1", "CANCEL"));
    expect(s().activeAlerts).toHaveLength(0);
  });

  it("setAlertLog giu 200 muc moi nhat truoc", async () => {
    const { useAppStore } = await freshStore();
    const s = () => useAppStore.getState();
    const entries = Array.from({ length: ALERT_LOG_MAX + 10 }, (_, i) =>
      makeLogEntry(`e${i}`, "r1"),
    );
    s().setAlertLog(entries);
    expect(s().alertLog).toHaveLength(ALERT_LOG_MAX);
    expect(s().alertLog[0]?.id).toBe("e0");
    expect(s().alertLog[ALERT_LOG_MAX - 1]?.id).toBe(`e${ALERT_LOG_MAX - 1}`);
  });

  it("removeAlertRule xoa ca activeAlerts + log cua rule", async () => {
    const { useAppStore } = await freshStore();
    const s = () => useAppStore.getState();
    s().addAlertRule(makeRule("r1"));
    s().recordAlertEvent(makeEvent("e1", "r1", "PRE"));
    s().setAlertLog([makeLogEntry("e1", "r1")]);
    s().removeAlertRule("r1");
    expect(s().activeAlerts).toHaveLength(0);
    expect(s().alertLog).toHaveLength(0);
  });
});
