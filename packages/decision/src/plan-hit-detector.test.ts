import { describe, expect, it } from "vitest";
import { detectPlanHits, type PlanHitPlan } from "./plan-hit-detector.js";

const TS = 1_700_000_000_000;

function buyPlan(): PlanHitPlan {
  return { side: "BUY", sl: 3635, tp1: 3670, tp2: 3690, tp3: 3710 };
}

function sellPlan(): PlanHitPlan {
  return { side: "SELL", sl: 3665, tp1: 3630, tp2: 3610, tp3: 3590 };
}

describe("detectPlanHits — TPO §3.1/§3.2 (D-TPO-02/03)", () => {
  it("TPO-02: BUY — nen dong khong cham muc nao -> khong hit", () => {
    expect(detectPlanHits(buyPlan(), { ts: TS, high: 3660, low: 3640 })).toEqual([]);
  });

  it("TPO-02: BUY — rau nen cham TP1 (high >= TP1) -> hit TP1, gia = high", () => {
    const hits = detectPlanHits(buyPlan(), { ts: TS, high: 3670, low: 3640 });
    expect(hits).toEqual([{ level: "TP1", hitCandleTs: TS, hitPrice: 3670, ambiguous: false }]);
  });

  it("TPO-02: BUY — rau nen cham SL (low <= SL) -> hit SL, gia = low", () => {
    const hits = detectPlanHits(buyPlan(), { ts: TS, high: 3660, low: 3635 });
    expect(hits).toEqual([{ level: "SL", hitCandleTs: TS, hitPrice: 3635, ambiguous: false }]);
  });

  it("TPO-02: BUY — 1 nen vuot ca TP1 va TP2 -> hit ca 2 theo thu tu TP1, TP2", () => {
    const hits = detectPlanHits(buyPlan(), { ts: TS, high: 3695, low: 3640 });
    expect(hits.map((h) => h.level)).toEqual(["TP1", "TP2"]);
    expect(hits[0]?.hitPrice).toBe(3695);
    expect(hits[1]?.hitPrice).toBe(3695);
  });

  it("TPO-02: BUY — 1 nen vuot TP3 -> hit TP1, TP2, TP3", () => {
    const hits = detectPlanHits(buyPlan(), { ts: TS, high: 3720, low: 3640 });
    expect(hits.map((h) => h.level)).toEqual(["TP1", "TP2", "TP3"]);
  });

  it("TPO-03: BUY — 1 nen cham ca SL va TP1 -> chi SL, ambiguous = true", () => {
    const hits = detectPlanHits(buyPlan(), { ts: TS, high: 3675, low: 3630 });
    expect(hits).toEqual([{ level: "SL", hitCandleTs: TS, hitPrice: 3630, ambiguous: true }]);
  });

  it("TPO-03: SELL — 1 nen cham ca SL va TP1 -> chi SL, ambiguous = true", () => {
    const hits = detectPlanHits(sellPlan(), { ts: TS, high: 3670, low: 3625 });
    expect(hits).toEqual([{ level: "SL", hitCandleTs: TS, hitPrice: 3670, ambiguous: true }]);
  });

  it("TPO-02: SELL — rau nen cham TP1 (low <= TP1) va TP2", () => {
    const hits = detectPlanHits(sellPlan(), { ts: TS, high: 3660, low: 3605 });
    expect(hits.map((h) => h.level)).toEqual(["TP1", "TP2"]);
    expect(hits[0]?.hitPrice).toBe(3605);
  });

  it("TPO-02: SELL — rau nen cham SL (high >= SL)", () => {
    const hits = detectPlanHits(sellPlan(), { ts: TS, high: 3665, low: 3640 });
    expect(hits).toEqual([{ level: "SL", hitCandleTs: TS, hitPrice: 3665, ambiguous: false }]);
  });

  it("TPO-02: ke hoach cu khong co TP3 (tp3 = null) — chi cham TP1/TP2/SL", () => {
    const legacy: PlanHitPlan = { ...buyPlan(), tp3: null };
    const hits = detectPlanHits(legacy, { ts: TS, high: 3720, low: 3640 });
    expect(hits.map((h) => h.level)).toEqual(["TP1", "TP2"]);
  });

  it("TPO-02: gia cham dung = moc nen (high/low), khong phai muc TP/SL", () => {
    const hits = detectPlanHits(buyPlan(), { ts: TS, high: 3688, low: 3640 });
    expect(hits).toEqual([{ level: "TP1", hitCandleTs: TS, hitPrice: 3688, ambiguous: false }]);
  });
});
