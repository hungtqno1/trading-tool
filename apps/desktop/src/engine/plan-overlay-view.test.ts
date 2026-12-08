import { describe, expect, it } from "vitest";
import { InMemoryDecisionEventsStore } from "@goldpulse/core";
import type { PlanHit, TradePlan } from "@goldpulse/decision";
import {
  buildPlanMarkers,
  buildPlanOverlayView,
  buildPlanPriceLines,
  buildPlanStatsInput,
  buildTradePlanView,
  findRestorableOverlayPlan,
  formatSampleDate,
  planOverlayEquals,
  toSeriesMarker,
  tradePlanFromRecord,
} from "./plan-overlay-view.js";

const T0 = 1_700_000_000_000;
const TF_MIN = 15;
const TF_MS = TF_MIN * 60_000;

function tradePlan(overrides: Partial<TradePlan> = {}): TradePlan {
  return {
    id: "plan-dec-1",
    decisionId: "dec-1",
    side: "BUY",
    entry: 3650,
    sl: 3635,
    tp1: 3670,
    tp2: 3690,
    tp3: 3710,
    rr: 1.29,
    riskAmount: 50,
    size: 0.03,
    sizeMissingReason: null,
    invalidation: 3640,
    expiryTs: T0 + 60 * TF_MS,
    assumptions: { spreadUsd: 0.3, slippageUsd: 0, feeUsd: 0, method: "zone", spreadNote: null },
    strategyVersion: "v1.2.0",
    ...overrides,
  };
}

describe("plan-overlay-view — TPO-05 (view-model + price line + marker)", () => {
  it("buildTradePlanView: nhan gia theo tickSize 0.01 (2 chu so); expired doi nhan Entry", () => {
    const plan = tradePlan();
    const view = buildTradePlanView(plan, T0, T0 + TF_MS, 0.01, "vi");
    expect(view.entryLabel).toBe("Entry 3650.00");
    expect(view.slLabel).toBe("SL 3635.00");
    expect(view.tp1Label).toBe("TP1 3670.00");
    expect(view.tp2Label).toBe("TP2 3690.00");
    expect(view.tp3Label).toBe("TP3 3710.00");
    expect(view.expired).toBe(false);
    const expired = buildTradePlanView(plan, T0, plan.expiryTs + 1, 0.01, "vi");
    expect(expired.expired).toBe(true);
    expect(expired.entryLabel).toBe("Entry (hết hạn vào lệnh)");
    const expiredEn = buildTradePlanView(plan, T0, plan.expiryTs + 1, 0.01, "en");
    expect(expiredEn.entryLabel).toBe("Entry (entry expired)");
  });

  it("buildTradePlanView: ke hoach cu (hasTp3 false) -> tp3 null, khong nhan TP3", () => {
    const view = buildTradePlanView(tradePlan(), T0, T0 + TF_MS, 0.01, "vi", false);
    expect(view.tp3).toBeNull();
    expect(view.tp3Label).toBeNull();
    expect(buildPlanPriceLines(view)).toHaveLength(4);
    expect(buildPlanPriceLines(view).map((l) => l.level)).toEqual(["entry", "sl", "tp1", "tp2"]);
  });

  it("buildPlanPriceLines: 5 duong, dung mau 3 sac tim + Entry xanh + SL do; expired Entry mo 50%", () => {
    const view = buildTradePlanView(tradePlan(), T0, T0 + TF_MS, 0.01, "vi");
    const lines = buildPlanPriceLines(view);
    expect(lines).toHaveLength(5);
    expect(lines.map((l) => l.level)).toEqual(["entry", "sl", "tp1", "tp2", "tp3"]);
    expect(lines[0]?.price).toBe(3650);
    expect(lines[0]?.color).toBe("#2962FF");
    expect(lines[0]?.title).toBe("Entry 3650.00");
    expect(lines[0]?.lineStyle).toBe(2);
    expect(lines[0]?.lineWidth).toBe(1);
    expect(lines[1]?.color).toBe("#F23645");
    expect(lines[2]?.color).toBe("#7B1FA2");
    expect(lines[3]?.color).toBe("#9C27B0");
    expect(lines[4]?.color).toBe("#BA68C8");
    const expired = buildTradePlanView(tradePlan(), T0, tradePlan().expiryTs + 1, 0.01, "vi");
    expect(buildPlanPriceLines(expired)[0]?.color).toBe("rgba(41, 98, 255, 0.5)");
    expect(buildPlanPriceLines(expired)[0]?.title).toBe("Entry (hết hạn vào lệnh)");
  });

  it("buildPlanMarkers: MUA duoi nen BUY; BAN tren nen SELL; ★TP tren nen / SL duoi nen (BUY)", () => {
    const plan = tradePlan();
    const hits: PlanHit[] = [
      { level: "TP1", hitCandleTs: T0 + TF_MS, hitPrice: 3670, ambiguous: false },
      { level: "SL", hitCandleTs: T0 + 2 * TF_MS, hitPrice: 3635, ambiguous: false },
    ];
    const markers = buildPlanMarkers(plan, T0, hits, "vi");
    expect(markers).toEqual([
      { time: T0, level: "CONFIRM", text: "MUA", position: "belowBar", color: "#00C853" },
      { time: T0 + TF_MS, level: "TP1", text: "★TP1", position: "aboveBar", color: "#7B1FA2" },
      { time: T0 + 2 * TF_MS, level: "SL", text: "SL", position: "belowBar", color: "#F23645" },
    ]);
    const sell = buildPlanMarkers(tradePlan({ side: "SELL" }), T0, hits, "en");
    expect(sell[0]).toEqual({
      time: T0,
      level: "CONFIRM",
      text: "SELL",
      position: "aboveBar",
      color: "#F23645",
    });
    // SELL: TP duoi nen, SL tren nen.
    expect(sell[1]?.position).toBe("belowBar");
    expect(sell[2]?.position).toBe("aboveBar");
  });

  it("toSeriesMarker: shape 'circle' (fallback v5.3.0 — khong co 'text'), time doi sang giay", () => {
    const m = toSeriesMarker({
      time: T0,
      level: "CONFIRM",
      text: "MUA",
      position: "belowBar",
      color: "#00C853",
    });
    expect(m.shape).toBe("circle");
    expect(m.text).toBe("MUA");
    expect(m.time).toBe(T0 / 1000);
  });

  it("buildPlanOverlayView: null khi khong co overlay; expired dung khi qua expiryTs", () => {
    const empty = buildPlanOverlayView({
      overlay: null,
      stats: null,
      nowMs: T0,
      tickSize: 0.01,
      symbol: "XAUUSD",
      timeframe: "M15",
      lang: "vi",
    });
    expect(empty.plan).toBeNull();
    expect(empty.hitMarkers).toEqual([]);
    expect(empty.expired).toBe(false);
    const plan = tradePlan();
    const view = buildPlanOverlayView({
      overlay: { plan, confirmTs: T0, hits: [], hasTp3: true },
      stats: null,
      nowMs: plan.expiryTs + 1,
      tickSize: 0.01,
      symbol: "XAUUSD",
      timeframe: "M15",
      lang: "vi",
    });
    expect(view.expired).toBe(true);
    expect(view.plan?.expired).toBe(true);
  });

  it("planOverlayEquals: cung noi dung -> true; khac hit/expired/stats -> false", () => {
    const base = buildPlanOverlayView({
      overlay: { plan: tradePlan(), confirmTs: T0, hits: [], hasTp3: true },
      stats: null,
      nowMs: T0,
      tickSize: 0.01,
      symbol: "XAUUSD",
      timeframe: "M15",
      lang: "vi",
    });
    const same = buildPlanOverlayView({
      overlay: { plan: tradePlan(), confirmTs: T0, hits: [], hasTp3: true },
      stats: null,
      nowMs: T0,
      tickSize: 0.01,
      symbol: "XAUUSD",
      timeframe: "M15",
      lang: "vi",
    });
    expect(planOverlayEquals(base, same)).toBe(true);
    expect(planOverlayEquals(base, null)).toBe(false);
    expect(planOverlayEquals(null, null)).toBe(true);
    const withHit = buildPlanOverlayView({
      overlay: {
        plan: tradePlan(),
        confirmTs: T0,
        hits: [{ level: "TP1", hitCandleTs: T0 + TF_MS, hitPrice: 3670, ambiguous: false }],
        hasTp3: true,
      },
      stats: null,
      nowMs: T0,
      tickSize: 0.01,
      symbol: "XAUUSD",
      timeframe: "M15",
      lang: "vi",
    });
    expect(planOverlayEquals(base, withHit)).toBe(false);
  });
});

function seedStore(): InMemoryDecisionEventsStore {
  return new InMemoryDecisionEventsStore();
}

function saveConfirm(
  store: InMemoryDecisionEventsStore,
  ts: number,
  side: "BUY" | "SELL" = "BUY",
  tp3: number | null = 3710,
) {
  store.saveDecisionEvent({
    id: `XAUUSD|M15|${ts}|CONFIRM`,
    symbol: "XAUUSD",
    timeframe: "M15",
    ts,
    decision: side,
    buyScore: 80,
    sellScore: 60,
    regime: "UPTREND",
    reasons: ["CONFIRM"],
    strategyVersion: "v1.2.0",
    dataSnapshotId: null,
  });
  store.saveTradePlan({
    id: `plan-dec-XAUUSD-${ts}-${side}`,
    decisionId: `dec-XAUUSD-${ts}-${side}`,
    side,
    entry: 3650,
    sl: 3635,
    tp1: 3670,
    tp2: 3690,
    tp3,
    rr: 1.29,
    riskAmount: 50,
    size: 0.03,
    sizeMissingReason: null,
    invalidation: 3640,
    expiryTs: ts + TF_MS,
    assumptions: { spreadUsd: 0.3, slippageUsd: 0, feeUsd: 0, method: "zone", spreadNote: null },
    strategyVersion: "v1.2.0",
  });
}

function saveHit(
  store: InMemoryDecisionEventsStore,
  planTs: number,
  level: string,
  hitCandleTs: number,
) {
  store.savePlanHitEvent({
    id: `plan-dec-XAUUSD-${planTs}-BUY|${level}`,
    planId: `plan-dec-XAUUSD-${planTs}-BUY`,
    decisionId: `dec-XAUUSD-${planTs}-BUY`,
    symbol: "XAUUSD",
    timeframe: "M15",
    level,
    hitCandleTs,
    hitPrice: 3670,
    ambiguous: false,
    createdAt: hitCandleTs + 1000,
  });
}

function saveCancel(store: InMemoryDecisionEventsStore, ts: number) {
  store.saveDecisionEvent({
    id: `XAUUSD|M15|${ts}|CANCEL`,
    symbol: "XAUUSD",
    timeframe: "M15",
    ts,
    decision: "WAIT",
    buyScore: 50,
    sellScore: 60,
    regime: "UPTREND",
    reasons: ["CANCEL", "SCORE_DROP"],
    strategyVersion: "v1.2.0",
    dataSnapshotId: null,
  });
}

describe("plan-overlay-view — TPO-07 (thong ke tu DB)", () => {
  it("12 ke hoach: 6 TP1 + 4 SL + 1 dang chay + 1 da huy -> TOTAL 10, % 60/40, running 1, cancelled 1", () => {
    const store = seedStore();
    const now = T0 + 20 * TF_MS;
    // 6 TP1 (co 1 ke hoach cham ca TP2), 4 SL, 1 running (moi nhat), 1 cancelled.
    for (let i = 0; i < 6; i++) {
      const ts = T0 + i * TF_MS;
      saveConfirm(store, ts);
      saveHit(store, ts, "TP1", ts + TF_MS);
      if (i === 0) saveHit(store, ts, "TP2", ts + 2 * TF_MS);
    }
    for (let i = 6; i < 10; i++) {
      const ts = T0 + i * TF_MS;
      saveConfirm(store, ts);
      saveHit(store, ts, "SL", ts + TF_MS);
    }
    saveConfirm(store, T0 + 10 * TF_MS);
    saveCancel(store, T0 + 10 * TF_MS + 1000);
    saveConfirm(store, T0 + 11 * TF_MS); // moi nhat -> dang chay
    const view = buildPlanStatsInput(store, "XAUUSD", TF_MIN, now, "vi");
    expect(view).not.toBeNull();
    expect(view?.stats.sampleCount).toBe(12);
    expect(view?.stats.total).toBe(10);
    expect(view?.stats.tp1).toBe(6);
    expect(view?.stats.tp2).toBe(1);
    expect(view?.stats.sl).toBe(4);
    expect(view?.stats.showPct).toBe(true);
    expect(view?.stats.tp1Pct).toBe(60);
    expect(view?.stats.slPct).toBe(40);
    expect(view?.stats.running).toBe(1);
    expect(view?.stats.cancelled).toBe(1);
    expect(view?.symbol).toBe("XAUUSD");
    expect(view?.timeframe).toBe("M15");
    expect(view?.sampleFromDate).toBe(formatSampleDate(T0, "vi"));
  });

  it("chua co CONFIRM -> null; TOTAL < 10 -> % null + showPct false", () => {
    const store = seedStore();
    expect(buildPlanStatsInput(store, "XAUUSD", TF_MIN, T0 + 20 * TF_MS, "vi")).toBeNull();
    saveConfirm(store, T0);
    saveHit(store, T0, "TP1", T0 + TF_MS);
    const view = buildPlanStatsInput(store, "XAUUSD", TF_MIN, T0 + 20 * TF_MS, "vi");
    expect(view?.stats.total).toBe(1);
    expect(view?.stats.showPct).toBe(false);
    expect(view?.stats.tp1Pct).toBeNull();
  });

  it("150 CONFIRM -> chi lay 100 gan nhat (sampleFromTs = ke hoach thu 51)", () => {
    const store = seedStore();
    for (let i = 0; i < 150; i++) {
      saveConfirm(store, T0 + i * TF_MS);
    }
    const view = buildPlanStatsInput(store, "XAUUSD", TF_MIN, T0 + 200 * TF_MS, "vi");
    expect(view?.stats.sampleCount).toBe(100);
    // 99 ke hoach cu hon bi CONFIRM moi thay the (chua cham gi) -> 'da
    // huy'; chi ke hoach moi nhat con dang chay (§4.2/§6.2).
    expect(view?.stats.running).toBe(1);
    expect(view?.stats.cancelled).toBe(99);
    // 100 ke hoach gan nhat: i=50..149 -> som nhat T0+50*TF.
    expect(view?.sampleFromDate).toBe(formatSampleDate(T0 + 50 * TF_MS, "vi"));
  });

  it("formatSampleDate theo ngon ngu: vi dd/mm/yyyy, en '1 Nov 2026' (ngay <= 12 khong doc nguoc)", () => {
    // Moc trua UTC (tien le formatDemoDateLabel, V11-4a) — ngay on dinh o moi mui gio.
    const nov1 = Date.UTC(2026, 10, 1, 12, 0, 0);
    expect(formatSampleDate(nov1, "vi")).toBe("01/11/2026");
    expect(formatSampleDate(nov1, "en")).toBe("1 Nov 2026");
    const nov27 = Date.UTC(2026, 10, 27, 12, 0, 0);
    expect(formatSampleDate(nov27, "vi")).toBe("27/11/2026");
    expect(formatSampleDate(nov27, "en")).toBe("27 Nov 2026");
    // Luong that: buildPlanStatsInput truyen lang vao dong mau.
    const store = seedStore();
    saveConfirm(store, nov1);
    const viewEn = buildPlanStatsInput(store, "XAUUSD", TF_MIN, nov1 + 20 * TF_MS, "en");
    expect(viewEn?.sampleFromDate).toBe("1 Nov 2026");
    const viewVi = buildPlanStatsInput(store, "XAUUSD", TF_MIN, nov1 + 20 * TF_MS, "vi");
    expect(viewVi?.sampleFromDate).toBe("01/11/2026");
  });

  it("ke hoach cu (tp3 null) -> legacyTp3Count 1, van dem TP1", () => {
    const store = seedStore();
    saveConfirm(store, T0, "BUY", null);
    saveHit(store, T0, "TP1", T0 + TF_MS);
    const view = buildPlanStatsInput(store, "XAUUSD", TF_MIN, T0 + 20 * TF_MS, "vi");
    expect(view?.stats.legacyTp3Count).toBe(1);
    expect(view?.stats.tp1).toBe(1);
  });

  it("CONFIRM moi thay the plan cu chua cham -> plan cu dem 'da huy'", () => {
    const store = seedStore();
    saveConfirm(store, T0);
    saveConfirm(store, T0 + TF_MS); // thay the, khong cham gi
    const view = buildPlanStatsInput(store, "XAUUSD", TF_MIN, T0 + 20 * TF_MS, "vi");
    expect(view?.stats.cancelled).toBe(1);
    expect(view?.stats.running).toBe(1);
    expect(view?.stats.total).toBe(0);
  });
});

describe("plan-overlay-view — TPO-08 (khoi phuc khi start)", () => {
  it("CONFIRM gan nhat da cham TP1, chua SL/TP3/CANCEL -> khoi phuc dung plan + hit", () => {
    const store = seedStore();
    saveConfirm(store, T0);
    saveHit(store, T0, "TP1", T0 + TF_MS);
    const restored = findRestorableOverlayPlan(store, "XAUUSD", TF_MIN, T0 + 20 * TF_MS);
    expect(restored).not.toBeNull();
    expect(restored?.plan.id).toBe("plan-dec-XAUUSD-1700000000000-BUY");
    expect(restored?.confirmTs).toBe(T0);
    expect(restored?.hits).toHaveLength(1);
    expect(restored?.hits[0]?.level).toBe("TP1");
    expect(restored?.hasTp3).toBe(true);
  });

  it("da cham SL -> khong khoi phuc; CANCEL sau CONFIRM -> khong khoi phuc; khong CONFIRM -> null", () => {
    const store = seedStore();
    saveConfirm(store, T0);
    saveHit(store, T0, "SL", T0 + TF_MS);
    expect(findRestorableOverlayPlan(store, "XAUUSD", TF_MIN, T0 + 20 * TF_MS)).toBeNull();

    const store2 = seedStore();
    saveConfirm(store2, T0);
    saveCancel(store2, T0 + 1000);
    expect(findRestorableOverlayPlan(store2, "XAUUSD", TF_MIN, T0 + 20 * TF_MS)).toBeNull();

    expect(findRestorableOverlayPlan(seedStore(), "XAUUSD", TF_MIN, T0)).toBeNull();
  });

  it("ke hoach cu (tp3 null) khoi phuc duoc, hasTp3 false, tp3 tinh lai theo cong thuc", () => {
    const store = seedStore();
    saveConfirm(store, T0, "BUY", null);
    const restored = findRestorableOverlayPlan(store, "XAUUSD", TF_MIN, T0 + 20 * TF_MS);
    expect(restored).not.toBeNull();
    expect(restored?.hasTp3).toBe(false);
    // tp3 tinh lai = entry + 3*(tp1-entry) = 3650 + 60 = 3710 (chi de
    // TradePlan hop le — overlay khong ve TP3 vi hasTp3 false).
    expect(restored?.plan.tp3).toBe(3710);
    const view = buildPlanOverlayView({
      overlay: restored,
      stats: null,
      nowMs: T0 + TF_MS,
      tickSize: 0.01,
      symbol: "XAUUSD",
      timeframe: "M15",
      lang: "vi",
    });
    expect(view.plan?.tp3).toBeNull();
    expect(view.plan).not.toBeNull();
    expect(buildPlanPriceLines(view.plan!)).toHaveLength(4);
  });
});

describe("plan-overlay-view — TPO-10/12 (khong repaint + hieu nang)", () => {
  it("TPO-10: build marker 2 lan -> bit-identical (khong doi nen)", () => {
    const plan = tradePlan();
    const hits: PlanHit[] = [
      { level: "TP1", hitCandleTs: T0 + TF_MS, hitPrice: 3670, ambiguous: false },
      { level: "TP2", hitCandleTs: T0 + 2 * TF_MS, hitPrice: 3690, ambiguous: false },
    ];
    const first = buildPlanMarkers(plan, T0, hits, "vi");
    const second = buildPlanMarkers(plan, T0, hits, "vi");
    expect(second).toEqual(first);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it("TPO-12: detector + recompute stats 100 ke hoach < 5 ms/lan", () => {
    const store = seedStore();
    for (let i = 0; i < 100; i++) {
      const ts = T0 + i * TF_MS;
      saveConfirm(store, ts);
      saveHit(store, ts, i % 2 === 0 ? "TP1" : "SL", ts + TF_MS);
    }
    const start = performance.now();
    const view = buildPlanStatsInput(store, "XAUUSD", TF_MIN, T0 + 200 * TF_MS, "vi");
    const elapsed = performance.now() - start;
    expect(view?.stats.total).toBe(100);
    expect(elapsed).toBeLessThan(5);
  });
});

describe("tradePlanFromRecord", () => {
  it("tp3 null -> hasTp3 false, tp3 tinh lai theo cong thuc; tp3 co -> giu nguyen", () => {
    const record = {
      id: "p1",
      decisionId: "d1",
      side: "BUY",
      entry: 3650,
      sl: 3635,
      tp1: 3670,
      tp2: 3690,
      tp3: null as number | null,
      rr: 1.29,
      riskAmount: 50,
      size: 0.03,
      sizeMissingReason: null as null,
      invalidation: 3640,
      expiryTs: T0 + TF_MS,
      assumptions: { spreadUsd: 0.3, slippageUsd: 0, feeUsd: 0, method: "zone", spreadNote: null },
      strategyVersion: "v1.2.0",
    };
    const legacy = tradePlanFromRecord(record);
    expect(legacy.hasTp3).toBe(false);
    expect(legacy.plan.tp3).toBe(3710);
    const fresh = tradePlanFromRecord({ ...record, tp3: 3710 });
    expect(fresh.hasTp3).toBe(true);
    expect(fresh.plan.tp3).toBe(3710);
  });
});
