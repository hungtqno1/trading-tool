/**
 * Thong ke cham muc Trade Plan — TPO §6 (D-TPO-05, D-TPO-06, D-TPO-08).
 *
 * Ham thuan, deterministic: cung input -> cung output (khong
 * Date.now, khong doc DB — test duoc trong Node). Nguoi goi (engine)
 * doc DB (decision_events + trade_plans + plan_hit_events) roi
 * truyen vao day — xem buildPlanStatsInput o
 * apps/desktop/src/engine/plan-overlay-view.ts.
 *
 * Quy tac (D-TPO-06): ket qua cua mot ke hoach chot o LAN CHAM DAU
 * TIEN (TP1 hoac SL).
 * - Cham TP1 truoc SL (hoac TP1 ma khong co SL) -> phan dinh, dem
 *   vao TOTAL + TP1; sau do neu cham TP2 -> +TP2; cham TP3 -> +TP3
 *   (TP2/TP3 la tap con cua TP1).
 * - Cham SL truoc TP1 (ke ca truong hop ambiguous — SL-first,
 *   D-TPO-03) -> phan dinh, dem vao TOTAL + SL.
 * - Chua cham TP1/SL ma bi CANCEL/thay the -> KHONG phan dinh:
 *   loai khoi TOTAL, dem vao "Da huy".
 * - Chua cham gi va van ACTIVE -> "Dang chay".
 *
 * Quy tac % (D-TPO-05): TOTAL < 10 -> % an (null) + ghi "chua du
 * mau". TOTAL >= 10 -> % lam tron nguyen.
 *
 * Ke hoach cu truoc TPO (tp3 NULL): dem vao TOTAL, khong bao gio
 * cham TP3 — dem vao legacyTp3Count de chu thich o dong mau.
 */

import type { PlanHitLevel } from "./plan-hit-detector.js";

export interface PlanStatsHitInput {
  level: PlanHitLevel;
  hitCandleTs: number;
}

export interface PlanStatsPlanInput {
  planId: string;
  confirmTs: number;
  /** false voi ke hoach cu truoc TPO (tp3 NULL — khong bao gio cham TP3). */
  hasTp3: boolean;
  hits: PlanStatsHitInput[];
  /** true khi ke hoach bi CANCEL / thay the boi CONFIRM moi truoc khi cham gi. */
  cancelled: boolean;
}

export interface PlanStats {
  /** So ke hoach trong mau (toi da 100 — nguoi goi cat truoc khi truyen). */
  sampleCount: number;
  /** So ke hoach da phan dinh (TP1 hoac SL o lan cham dau). */
  total: number;
  tp1: number;
  tp2: number;
  tp3: number;
  sl: number;
  /** % tren TOTAL; null khi TOTAL < 10 (an % — D-TPO-05). */
  tp1Pct: number | null;
  tp2Pct: number | null;
  tp3Pct: number | null;
  slPct: number | null;
  /** true khi TOTAL >= 10 (hien %). */
  showPct: boolean;
  /** Ke hoach chua cham gi va van ACTIVE. */
  running: number;
  /** Ke hoach bi CANCEL/thay the truoc khi cham gi. */
  cancelled: number;
  /** So ke hoach truoc TPO trong mau (khong co TP3). */
  legacyTp3Count: number;
  /** ts CONFIRM cu nhat trong mau; null khi mau rong. */
  sampleFromTs: number | null;
}

function pct(count: number, total: number, showPct: boolean): number | null {
  if (!showPct || total === 0) return null;
  return Math.round((count / total) * 100);
}

/**
 * Tinh thong ke cham muc tu danh sach ke hoach CONFIRM trong mau.
 * Input khong can sap xep truoc — ham tu sap xep theo confirmTs de
 * tinh sampleFromTs (moi ke hoach chi tinh 1 lan, khong phu thuoc
 * thu tu truyen vao).
 */
export function computePlanStats(plans: readonly PlanStatsPlanInput[]): PlanStats {
  let total = 0;
  let tp1 = 0;
  let tp2 = 0;
  let tp3 = 0;
  let sl = 0;
  let running = 0;
  let cancelled = 0;
  let legacyTp3Count = 0;
  let sampleFromTs: number | null = null;

  const sorted = [...plans].sort((a, b) => a.confirmTs - b.confirmTs);
  for (const plan of sorted) {
    if (sampleFromTs === null || plan.confirmTs < sampleFromTs) {
      sampleFromTs = plan.confirmTs;
    }
    if (!plan.hasTp3) legacyTp3Count += 1;
    // Lan cham dau quyet dinh: TP1 hoac SL som nhat theo
    // hitCandleTs. Cung moc: SL thang (D-TPO-03 — detector da dam
    // bao khong co ca TP + SL cung nen, day la phong thu).
    const decisive = firstDecisiveHit(plan.hits);
    if (decisive === "TP1") {
      total += 1;
      tp1 += 1;
      if (plan.hits.some((h) => h.level === "TP2")) tp2 += 1;
      if (plan.hits.some((h) => h.level === "TP3")) tp3 += 1;
    } else if (decisive === "SL") {
      total += 1;
      sl += 1;
    } else if (plan.cancelled) {
      cancelled += 1;
    } else {
      running += 1;
    }
  }

  const show = total >= 10;
  return {
    sampleCount: plans.length,
    total,
    tp1,
    tp2,
    tp3,
    sl,
    tp1Pct: pct(tp1, total, show),
    tp2Pct: pct(tp2, total, show),
    tp3Pct: pct(tp3, total, show),
    slPct: pct(sl, total, show),
    showPct: show,
    running,
    cancelled,
    legacyTp3Count,
    sampleFromTs,
  };
}

/** "TP1" | "SL" | null — lan cham dau (TP1 hoac SL) cua ke hoach. */
function firstDecisiveHit(hits: readonly PlanStatsHitInput[]): "TP1" | "SL" | null {
  let earliest: number | null = null;
  let result: "TP1" | "SL" | null = null;
  for (const h of hits) {
    if (h.level !== "TP1" && h.level !== "SL") continue;
    if (earliest === null || h.hitCandleTs < earliest) {
      earliest = h.hitCandleTs;
      result = h.level;
    } else if (h.hitCandleTs === earliest && h.level === "SL") {
      // Cung moc: SL thang (D-TPO-03).
      result = "SL";
    }
  }
  return result;
}
