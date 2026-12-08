import { describe, expect, it } from "vitest";
import { computePlanStats, type PlanStatsPlanInput } from "./plan-stats.js";

const T0 = 1_700_000_000_000;
const TF = 15 * 60_000;

function plan(
  planId: string,
  confirmTs: number,
  overrides: Partial<PlanStatsPlanInput> = {},
): PlanStatsPlanInput {
  return { planId, confirmTs, hasTp3: true, hits: [], cancelled: false, ...overrides };
}

function hit(level: "TP1" | "TP2" | "TP3" | "SL", hitCandleTs: number, ambiguous = false) {
  return { level, hitCandleTs, hitPrice: 0, ambiguous };
}

describe("computePlanStats — TPO §6.2 (D-TPO-05/06)", () => {
  it("TPO-06: rong -> total 0, % null, showPct false", () => {
    const s = computePlanStats([]);
    expect(s).toEqual({
      sampleCount: 0,
      total: 0,
      tp1: 0,
      tp2: 0,
      tp3: 0,
      sl: 0,
      tp1Pct: null,
      tp2Pct: null,
      tp3Pct: null,
      slPct: null,
      showPct: false,
      running: 0,
      cancelled: 0,
      legacyTp3Count: 0,
      sampleFromTs: null,
    });
  });

  it("TPO-06: ke hoach chay (chua cham gi, van ACTIVE) -> running, khong tinh TOTAL", () => {
    const s = computePlanStats([plan("p1", T0)]);
    // D-TPO-05/06: TOTAL = so ke hoach DA PHAN DINH (TP1 hoac SL);
    // ke hoach chua cham gi khong tinh TOTAL.
    expect(s.total).toBe(0);
    expect(s.running).toBe(1);
    expect(s.showPct).toBe(false);
    expect(s.tp1Pct).toBeNull();
    expect(s.sampleFromTs).toBe(T0);
  });

  it("TPO-06: ke hoach bi huy (khong hit) -> cancelled, khong tinh TOTAL", () => {
    const s = computePlanStats([plan("p1", T0, { cancelled: true })]);
    expect(s.total).toBe(0);
    expect(s.cancelled).toBe(1);
    expect(s.running).toBe(0);
  });

  it("TPO-06: hit TP1 roi chay tiep -> dem TP1, da phan dinh (khong con 'dang chay')", () => {
    const s = computePlanStats([plan("p1", T0, { hits: [hit("TP1", T0 + TF)] })]);
    expect(s.total).toBe(1);
    expect(s.tp1).toBe(1);
    expect(s.tp2).toBe(0);
    expect(s.sl).toBe(0);
    // Ket qua chot o lan cham dau: da phan dinh nen khong dem 'dang chay'.
    expect(s.running).toBe(0);
  });

  it("TPO-06: hit TP1 roi TP2 -> dem ca TP1 va TP2 (ket qua theo TP1)", () => {
    const s = computePlanStats([
      plan("p1", T0, { hits: [hit("TP1", T0 + TF), hit("TP2", T0 + 2 * TF)] }),
    ]);
    expect(s.tp1).toBe(1);
    expect(s.tp2).toBe(1);
    expect(s.tp3).toBe(0);
    expect(s.sl).toBe(0);
    expect(s.running).toBe(0);
  });

  it("TPO-06: hit TP1 roi TP3 -> dem TP1, TP2, TP3; ke hoach ket thuc (khong running)", () => {
    const s = computePlanStats([
      plan("p1", T0, {
        hits: [hit("TP1", T0 + TF), hit("TP2", T0 + 2 * TF), hit("TP3", T0 + 3 * TF)],
      }),
    ]);
    expect(s.tp1).toBe(1);
    expect(s.tp2).toBe(1);
    expect(s.tp3).toBe(1);
    expect(s.running).toBe(0);
  });

  it("TPO-06: hit SL (khong qua TP1) -> dem SL; ket thuc", () => {
    const s = computePlanStats([plan("p1", T0, { hits: [hit("SL", T0 + TF)] })]);
    expect(s.sl).toBe(1);
    expect(s.tp1).toBe(0);
    expect(s.running).toBe(0);
  });

  it("TPO-06: hit SL sau TP1 -> chi dem TP1 (ket qua chot o lan cham dau, SL sau khong dem)", () => {
    const s = computePlanStats([
      plan("p1", T0, { hits: [hit("TP1", T0 + TF), hit("SL", T0 + 2 * TF)] }),
    ]);
    expect(s.tp1).toBe(1);
    expect(s.sl).toBe(0);
    expect(s.running).toBe(0);
  });

  it("TPO-06: cung ts hit TP1 va SL (ambiguous) -> SL thang (ket qua SL, khong TP1)", () => {
    const s = computePlanStats([
      plan("p1", T0, { hits: [hit("TP1", T0 + TF), hit("SL", T0 + TF, true)] }),
    ]);
    expect(s.tp1).toBe(0);
    expect(s.sl).toBe(1);
  });

  it("TPO-06: ke hoach cu khong TP3 (hasTp3 false) -> dem legacyTp3Count, khong dem TP3", () => {
    const s = computePlanStats([
      plan("p1", T0, { hasTp3: false, hits: [hit("TP1", T0 + TF), hit("TP2", T0 + 2 * TF)] }),
    ]);
    expect(s.legacyTp3Count).toBe(1);
    expect(s.tp2).toBe(1);
    expect(s.tp3).toBe(0);
  });

  it("TPO-05: TOTAL >= 10 -> hien % (lam tron 1 chu so thap phan)", () => {
    const plans: PlanStatsPlanInput[] = [];
    for (let i = 0; i < 10; i++) {
      plans.push(
        plan(`p${i}`, T0 + i * TF, {
          hits: i < 6 ? [hit("TP1", T0 + (i + 1) * TF)] : [hit("SL", T0 + (i + 1) * TF)],
        }),
      );
    }
    const s = computePlanStats(plans);
    expect(s.total).toBe(10);
    expect(s.showPct).toBe(true);
    expect(s.tp1Pct).toBe(60);
    expect(s.slPct).toBe(40);
    expect(s.tp2Pct).toBe(0);
  });

  it("TPO-05: ham tinh dung mau duoc truyen (cat 100 do nguoi goi — buildPlanStatsInput)", () => {
    const plans: PlanStatsPlanInput[] = [];
    for (let i = 0; i < 150; i++) {
      plans.push(plan(`p${i}`, T0 + i * TF, { hits: [hit("TP1", T0 + (i + 1) * TF)] }));
    }
    const s = computePlanStats(plans);
    // Khong cat trong ham: nguoi goi (engine) chi truyen 100 ke hoach
    // gan nhat; ham tinh dung mau nhan duoc, sampleFromTs = som nhat.
    expect(s.sampleCount).toBe(150);
    expect(s.total).toBe(150);
    expect(s.sampleFromTs).toBe(T0);
    // Gioi han 100 duoc kiem o test buildPlanStatsInput (plan-overlay-view.test.ts, TPO-07).
    expect(computePlanStats(plans.slice(-100)).sampleCount).toBe(100);
    expect(computePlanStats(plans.slice(-100)).sampleFromTs).toBe(T0 + 50 * TF);
  });

  it("TPO-06: ke hoach bi huy nhung da hit TP1 truoc do -> dem TP1, khong dem 'da huy'", () => {
    const s = computePlanStats([plan("p1", T0, { hits: [hit("TP1", T0 + TF)], cancelled: true })]);
    // D-TPO-06: CANCEL sau khi da cham khong doi ket qua; 'da huy'
    // chi dem ke hoach bi huy TRUOC KHI cham gi.
    expect(s.total).toBe(1);
    expect(s.tp1).toBe(1);
    expect(s.cancelled).toBe(0);
  });

  it("TPO-06: ke hoach bi huy sau khi hit SL -> dem SL, khong chay", () => {
    const s = computePlanStats([plan("p1", T0, { hits: [hit("SL", T0 + TF)], cancelled: true })]);
    expect(s.sl).toBe(1);
    expect(s.running).toBe(0);
  });
});
