import { describe, expect, it } from "vitest";
import { EventBus, MarketDataHub, ServerClock } from "@goldpulse/core";
import type { AlertBusPayload, Candle, Tick } from "@goldpulse/core";
import { MemoryReplayProvider } from "@goldpulse/providers/src/memory-replay.js";
import {
  AlertEngine,
  AlertLog,
  NotificationDispatcher,
  RuleStore,
  TelegramChannel,
} from "@goldpulse/alerts";
import type { DataGate } from "@goldpulse/alerts";
import type { AlertEvent, AlertEventStage, AlertRule } from "@goldpulse/alerts";
import { AlertValuesProvider, formatAlertPopup } from "./engine.js";
import { useAppStore } from "../store.js";

/**
 * Wiring that GD4 (nhom D): AlertValuesProvider that (tinh RSI/ATR that
 * tu nen) + AlertEngine (nhom B) + NotificationDispatcher (nhom C) +
 * TelegramChannel (nhom C, chua cau hinh) + sync vao zustand store.
 *
 * Du lieu tung giay nhu harness cua nhom B (1 tick/giay, gia nhay
 * 3660 -> 3680 tu giay 210 va giu): RSI(14) that vuot 60 sau ~15 nen M1
 * -> PRE roi CONFIRM; popup gui notice; telegram khong duoc tinh la
 * delivered (chua cau hinh).
 *
 * Khac alert-runtime.test.ts (demo 1 tick/nen — chi len ARMED): test nay
 * chung minh chuoi that chay du khi du lieu du hat (live / fixture
 * tung giay).
 */
const MONDAY_NOON = Date.UTC(2026, 10, 30, 12, 0, 0);

function secondCandles(startTs: number, prices: number[]): Candle[] {
  return prices.map((p, i) => ({
    ts: startTs + i * 1000,
    o: p,
    h: p,
    l: p,
    c: p,
    v: 1,
    closed: true,
  }));
}

describe("alert wiring that (provider + engine + dispatcher)", () => {
  it("RSI that vuot 60 -> PRE + CONFIRM, popup delivered, telegram khong", async () => {
    const prices: number[] = [];
    for (let i = 0; i < 3600; i++) prices.push(i < 210 ? 3660 : 3680);
    const fixture = secondCandles(MONDAY_NOON, prices);

    const rule: AlertRule = {
      id: "alert-wire-rsi",
      name: "Test wiring — RSI vuot 60",
      enabled: true,
      symbol: "XAUUSD",
      timeframe: "M1",
      side: "BUY",
      leadTimeSec: 60,
      stabilitySec: 3,
      logic: "AND",
      conditions: [{ left: "rsi.value", op: ">", right: 60 }],
      channels: ["popup", "telegram"],
      cooldownBars: 1,
    };

    const bus = new EventBus();
    const clock = new ServerClock();
    const hub = new MarketDataHub(bus, clock, { preloadHistory: false });
    const ruleStore = new RuleStore([rule]);
    const values = new AlertValuesProvider();
    const log = new AlertLog();
    let lastTickTs: number | null = null;
    const gate: DataGate = {
      // V11-1 (D-9): truyen gio mo phong (tick cuoi) nhu HubDataGate —
      // khong truyen thi Hub dung wall-clock, du lieu fixture (2026-11-30)
      // se luon bi coi la stale va khong bao gio co PRE.
      isReliable: (s, ts) => hub.isDataReliable(s, ts, lastTickTs ?? undefined),
      paused: (s) => hub.alertsPaused(s, lastTickTs ?? undefined),
      hasRealData: (s) => hub.candles(s, 1).some((c) => c.missing !== true),
    };
    const engine = new AlertEngine({
      rules: ruleStore,
      bus,
      values,
      gate,
      log,
      // V11-4a (D-22): truyen dong ho mo phong (tick cuoi) nhu gate —
      // khong truyen thi engine dung Date.now, tick fixture (2026-11-30)
      // bi coi la stale va khong bao gio co PRE.
      now: () => lastTickTs ?? Date.now(),
    });
    const telegram = new TelegramChannel({ store: { getCredentials: async () => null } });
    const dispatcher = new NotificationDispatcher({
      senders: {
        popup: (e) => {
          const r = ruleStore.get(e.ruleId);
          if (!r) throw new Error("rule not found");
          useAppStore.getState().setNotice(formatAlertPopup(e, r));
        },
        telegram,
      },
      log,
    });

    // Ban sao dung logic onAlertBus cua desktop engine (bus -> store).
    const onBus = async (payload: AlertBusPayload, stage: AlertEventStage): Promise<void> => {
      const r = ruleStore.get(payload.ruleId);
      if (!r) return;
      const entry = log
        .list()
        .find((e) => e.ruleId === payload.ruleId && e.stage === stage && e.barTs === payload.barTs);
      if (!entry) return;
      useAppStore
        .getState()
        .recordAlertEvent({ ...entry, deliveredChannels: [...entry.deliveredChannels] });
      await dispatcher.dispatch({ ...entry, deliveredChannels: [...entry.deliveredChannels] }, r);
      const entries = log.list();
      useAppStore.getState().setAlertLog([...entries].reverse());
    };
    bus.on("alert:pre", (p) => void onBus(p, "PRE"));
    bus.on("alert:confirm", (p) => void onBus(p, "CONFIRM"));
    bus.on("alert:cancel", (p) => void onBus(p, "CANCEL"));

    // Lai theo harness cua nhom B: candle:update -> dong nen da qua +
    // update nen dang chay; moi tick = 1 lan danh gia.
    let lastTfTs: number | null = null;
    const forward = (): void => {
      const all = hub.candles("XAUUSD", 1);
      const current = all[all.length - 1];
      if (!current) return;
      if (lastTfTs !== null && current.ts !== lastTfTs) {
        for (const bar of all) {
          if (bar.ts >= lastTfTs && bar.ts < current.ts) {
            values.refresh(all, bar.c, ["atr", "rsi"]);
            engine.onCandleClose(bar);
          }
        }
      }
      lastTfTs = current.ts;
      values.refresh(all, current.c, ["atr", "rsi"]);
      engine.onCandleUpdate(current);
    };
    bus.on("tick", (t: Tick) => {
      lastTickTs = t.ts;
    });
    bus.on("candle:update", () => forward());

    engine.start();
    const replay = new MemoryReplayProvider(fixture, "XAUUSD", 0);
    await hub.start("XAUUSD", replay);
    // Cho cac dispatch bat dong bo (telegram tra ngay, khong goi mang).
    await new Promise((r) => setTimeout(r, 50));

    const entries = log.list();
    expect(entries.some((e) => e.stage === "PRE")).toBe(true);
    expect(entries.some((e) => e.stage === "CONFIRM")).toBe(true);
    // RSI that da duoc tinh tu nen (khong phai gia tri gia).
    const snap = values.getSnapshot();
    expect(snap.indicators["rsi"]?.["value"]).not.toBeNull();
    expect(snap.atr).not.toBeNull();
    // Popup that da gui; telegram chua cau hinh nen khong bao gio delivered.
    expect(entries.some((e) => e.deliveredChannels.includes("popup"))).toBe(true);
    expect(entries.some((e) => e.deliveredChannels.includes("telegram"))).toBe(false);
    // Store da sync: log + notice co ten ma + disclaimer.
    const s = useAppStore.getState();
    expect(s.alertLog.length).toBeGreaterThan(0);
    expect(s.notice).toContain("XAUUSD");
    expect(s.notice).toContain("Không phải khuyến nghị đầu tư.");

    engine.stop();
    hub.stop("XAUUSD");
  });
});

describe("formatAlertPopup — 2 nhanh (V11-4a §2)", () => {
  const rule: AlertRule = {
    id: "r-popup",
    name: "Test M1",
    enabled: true,
    symbol: "XAUUSD",
    timeframe: "M1",
    side: "BUY",
    leadTimeSec: 60,
    stabilitySec: 3,
    logic: "AND",
    conditions: [{ left: "rsi.value", op: ">", right: 60 }],
    channels: ["popup"],
    cooldownBars: 1,
  };

  function event(stage: AlertEventStage, overrides: Partial<AlertEvent> = {}): AlertEvent {
    return {
      id: `evt-${stage}`,
      ruleId: "r-popup",
      stage,
      barTs: MONDAY_NOON,
      firedAt: MONDAY_NOON + 240_000,
      price: 3680,
      deliveredChannels: [],
      ...overrides,
    };
  }

  it("condition PRE: 1 dong, co 'còn N giây', khong MUA/BAN, co disclaimer", () => {
    const text = formatAlertPopup(event("PRE", { payload: { remainingSec: 37 } }), rule);
    expect(text).toBe(
      "Cảnh báo điều kiện (Sớm): Test M1 — XAUUSD (M1) @ 3.680,0 — còn 37 giây — Không phải khuyến nghị đầu tư.",
    );
    expect(text).not.toMatch(/MUA|BÁN|BUY|SELL/);
    expect(text.split("\n")).toHaveLength(1);
  });

  it("condition CONFIRM/CANCEL: khong 'còn N giây'", () => {
    expect(formatAlertPopup(event("CONFIRM"), rule)).toBe(
      "Cảnh báo điều kiện (Xác nhận): Test M1 — XAUUSD (M1) @ 3.680,0 — Không phải khuyến nghị đầu tư.",
    );
    expect(formatAlertPopup(event("CANCEL"), rule)).toBe(
      "Cảnh báo điều kiện (Hủy): Test M1 — XAUUSD (M1) @ 3.680,0 — Không phải khuyến nghị đầu tư.",
    );
  });

  it("decision (event gia, D-52/D-51): 'Thiết lập tăng đạt chuẩn (Sớm)'", () => {
    const text = formatAlertPopup(
      event("PRE", { kind: "decision", payload: { buyScore: 78 } }),
      rule,
    );
    expect(text).toBe(
      "Thiết lập tăng đạt chuẩn (Sớm): Test M1 — XAUUSD (M1) @ 3.680,0 — Không phải khuyến nghị đầu tư.",
    );
    const sellRule: AlertRule = { ...rule, side: "SELL" };
    expect(formatAlertPopup(event("CONFIRM", { kind: "decision" }), sellRule)).toContain(
      "Thiết lập giảm đạt chuẩn (Xác nhận)",
    );
  });

  it("EN: popup 2 nhanh dich het, khong con tieng Viet", () => {
    useAppStore.getState().setLanguage("en");
    try {
      expect(formatAlertPopup(event("PRE", { payload: { remainingSec: 37 } }), rule)).toBe(
        "Condition alert (Pre): Test M1 — XAUUSD (M1) @ 3,680.0 — 37s left — Not investment advice.",
      );
      expect(formatAlertPopup(event("PRE", { kind: "decision" }), rule)).toBe(
        "Up qualified setup (Pre): Test M1 — XAUUSD (M1) @ 3,680.0 — Not investment advice.",
      );
      const sellRule: AlertRule = { ...rule, side: "SELL" };
      expect(formatAlertPopup(event("CONFIRM", { kind: "decision" }), sellRule)).toContain(
        "Down qualified setup (Confirmed)",
      );
    } finally {
      useAppStore.getState().setLanguage("vi");
    }
  });

  it("thieu kind -> mac dinh condition", () => {
    const text = formatAlertPopup(event("PRE", { payload: { remainingSec: 60 } }), rule);
    expect(text).toContain("Cảnh báo điều kiện");
    expect(text).not.toContain("đạt chuẩn");
  });

  it("rule giá-ngưỡng (mẫu R5 §4): hướng + ngưỡng + hiện tại + khoảng cách, vi+en", () => {
    const priceRule: AlertRule = {
      ...rule,
      name: "Cảnh báo giá XAUUSD @ 3583",
      timeframe: "M9",
      conditions: [{ left: "price", op: ">=", right: 3583 }],
    };
    const confirm = event("CONFIRM", { price: 3730.36893 });
    expect(formatAlertPopup(confirm, priceRule)).toBe(
      "Cảnh báo điều kiện (Xác nhận): Cảnh báo giá XAUUSD @ 3583 — giá trên ngưỡng 3.583, hiện tại 3.730,4 (+147,4; +4,11%) — Không phải khuyến nghị đầu tư.",
    );
    expect(formatAlertPopup(confirm, priceRule)).not.toMatch(/MUA|BÁN|BUY|SELL/);

    const belowRule: AlertRule = {
      ...priceRule,
      name: "Cảnh báo giá XAUUSD @ 3800",
      conditions: [{ left: "price", op: "<=", right: 3800 }],
    };
    expect(formatAlertPopup(confirm, belowRule)).toContain(
      "giá dưới ngưỡng 3.800, hiện tại 3.730,4 (-69,6; -1,83%)",
    );

    const crossRule: AlertRule = {
      ...priceRule,
      conditions: [{ left: "price", op: "crossAbove", right: 3583 }],
    };
    expect(formatAlertPopup(confirm, crossRule)).toContain("đã cắt lên trên ngưỡng 3.583");

    // Sớm giá-ngưỡng kèm đếm ngược như nhánh chung (R5 rà lại 2026-12-11).
    const pre = event("PRE", { price: 3730.36893, payload: { remainingSec: 37 } });
    expect(formatAlertPopup(pre, priceRule)).toBe(
      "Cảnh báo điều kiện (Sớm): Cảnh báo giá XAUUSD @ 3583 — giá trên ngưỡng 3.583, hiện tại 3.730,4 (+147,4; +4,11%) — còn 37 giây — Không phải khuyến nghị đầu tư.",
    );

    useAppStore.getState().setLanguage("en");
    try {
      expect(formatAlertPopup(confirm, priceRule)).toBe(
        "Condition alert (Confirmed): Cảnh báo giá XAUUSD @ 3583 — above threshold 3,583, now 3,730.4 (+147.4; +4.11%) — Not investment advice.",
      );
    } finally {
      useAppStore.getState().setLanguage("vi");
    }
  });
});
