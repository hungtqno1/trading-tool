/**
 * View-model Trade Plan Overlay (TPO §7, D-TPO-01..09).
 *
 * Engine xay tu DecisionService.overlayState() + DecisionEventsStore
 * (DB) roi ghi vao ChartCellState.planOverlay; ChartCell chi doc
 * view-model nay de ve price line / marker + mount PlanStatsPanel.
 *
 * Quy tac:
 * - Ham thuan, khong doc Date.now (nowMs truyen vao — test duoc).
 * - Chi ve ke hoach dang ACTIVE (§5.3) — ke hoach da ket thuc khong
 *   ve lai lich su tren bieu do.
 * - Nhan gia dinh dang san theo tickSize cua contract spec (mac dinh
 *   2 chu so) — ChartCell khong can biet precision.
 * - Marker shape 'text' KHONG ton tai o lightweight-charts 5.3.0
 *   (da pin ^5.0.8, lockfile 5.3.0 — xem ADR-0056 §5.4): fallback
 *   shape 'circle' + truong text (nhan "MUA"/"★TP1"/"SL").
 */

import type { IPriceLine, ISeriesApi, LineStyle, SeriesMarker, Time } from "lightweight-charts";
import type {
  DecisionEventsStore,
  DecisionEventRecord,
  PlanHitEventRecord,
  TradePlanRecord,
} from "@goldpulse/core";
import {
  computePlanStats,
  tickSizeDigits,
  type PlanHit,
  type PlanStats,
  type TradePlan,
} from "@goldpulse/decision";
import { STRINGS } from "../i18n.js";
import type { Language } from "../store.js";

/** Mau duong gia (§5.1 — R4 chon 3 sac tim phan biet TP1 -> TP3). */
export const PLAN_OVERLAY_COLORS = {
  entry: "#2962FF",
  entryExpired: "rgba(41, 98, 255, 0.5)",
  sl: "#F23645",
  tp1: "#7B1FA2",
  tp2: "#9C27B0",
  tp3: "#BA68C8",
  buyMarker: "#00C853",
  sellMarker: "#F23645",
} as const;

/** Mau marker cham muc (§5.2–5.3). */
export const PLAN_HIT_MARKER_COLORS: Record<PlanHitLevel, string> = {
  TP1: PLAN_OVERLAY_COLORS.tp1,
  TP2: PLAN_OVERLAY_COLORS.tp2,
  TP3: PLAN_OVERLAY_COLORS.tp3,
  SL: PLAN_OVERLAY_COLORS.sl,
};

export type PlanHitLevel = "TP1" | "TP2" | "TP3" | "SL";

/** Trade Plan o dang view — tai dung TradePlan + nhan da dinh dang (§7). */
export interface TradePlanView {
  id: string;
  decisionId: string;
  side: "BUY" | "SELL";
  entry: number;
  sl: number;
  tp1: number;
  tp2: number;
  /** null voi ke hoach cu truoc TPO (tp3 NULL trong DB). */
  tp3: number | null;
  confirmTs: number;
  expiryTs: number;
  /** true khi now > expiryTs (Entry mo + nhan "het han"). */
  expired: boolean;
  /** Nhan ve len price line: "Entry 3774.39" / "Entry (hết hạn vào lệnh)". */
  entryLabel: string;
  slLabel: string;
  tp1Label: string;
  tp2Label: string;
  tp3Label: string | null;
}

/** 1 marker ke hoach (MUA/BAN o nen CONFIRM, ★ muc o nen cham). */
export interface PlanHitMarker {
  /** Moc mo nen (ms) — SeriesMarker.time dung so (UTCTimestamp). */
  time: number;
  level: "CONFIRM" | PlanHitLevel;
  text: string;
  position: "aboveBar" | "belowBar";
  color: string;
}

/** Bang thong ke 100 ke hoach gan nhat (§6) — kem chuoi hien thi. */
export interface PlanStatsView {
  stats: PlanStats;
  symbol: string;
  timeframe: string;
  /** Ngay CONFIRM cu nhat trong mau (dd/mm/yyyy, gio dia phuong). */
  sampleFromDate: string;
}

export interface PlanOverlayView {
  /** Ke hoach ACTIVE (null khi khong co). */
  plan: TradePlanView | null;
  /** Marker ke hoach — chi ke hoach ACTIVE (§5.3). */
  hitMarkers: PlanHitMarker[];
  /** Bang thong ke (null khi chua co CONFIRM nao). */
  stats: PlanStatsView | null;
  /** true khi now > plan.expiryTs (Entry mo + nhan "het han"). */
  expired: boolean;
  symbol: string;
  timeframe: string;
}

/** 1 duong gia cua overlay — ChartCell tao price line tu spec nay. */
export interface PlanPriceLineSpec {
  level: "entry" | "sl" | "tp1" | "tp2" | "tp3";
  price: number;
  color: string;
  title: string;
  /** LineStyle.Dashed (2) — dung so de khong import runtime lightweight-charts. */
  lineStyle: LineStyle;
  lineWidth: 1;
}

/** LineStyle.Dashed cua lightweight-charts v5 (= 2, da xac minh tren 5.3.0). */
const LINE_STYLE_DASHED = 2 as LineStyle;

/**
 * Dong bo price line overlay len series (§5.1/TPO-13) — ham thuan tren
 * interface toi thieu cua series nen test duoc trong Node voi mock
 * series (khong can render ChartCell). Chi tao/xoa khi trang thai
 * overlay doi: line ton tai duoc cap nhat tai cho (applyOptions);
 * line thua bi xoa dung handle; goi lai voi cung spec la no-op.
 */
export function syncPlanPriceLines(
  series: Pick<ISeriesApi<"Candlestick" | "Line">, "createPriceLine" | "removePriceLine">,
  current: Map<PlanPriceLineSpec["level"], IPriceLine>,
  specs: readonly PlanPriceLineSpec[],
): void {
  const wanted = new Set(specs.map((s) => s.level));
  for (const [level, line] of current) {
    if (wanted.has(level)) continue;
    try {
      series.removePriceLine(line);
    } catch {
      /* series co the da bi huy */
    }
    current.delete(level);
  }
  for (const spec of specs) {
    const existing = current.get(spec.level);
    if (existing !== undefined) {
      existing.applyOptions({ price: spec.price, color: spec.color, title: spec.title });
      continue;
    }
    const line = series.createPriceLine({
      price: spec.price,
      color: spec.color,
      lineWidth: spec.lineWidth,
      lineStyle: spec.lineStyle,
      axisLabelVisible: true,
      title: spec.title,
    });
    current.set(spec.level, line);
  }
}

function t(lang: Language, key: string): string {
  return STRINGS[lang]?.[key] ?? key;
}

function formatPrice(price: number, digits: number): string {
  return price.toFixed(digits);
}

/**
 * Ngay trong dong mau (dong mau §6.3), theo ngon ngu hien thi, gio dia phuong.
 * vi: dd/mm/yyyy ("01/11/2026"). en: Intl en-GB "1 Nov 2026" (tien le
 * formatDemoDateLabel, V11-4a) — ngay <= 12 khong doc nguoc duoc
 * ("01/11/2026" doc thanh 11 thang 1 o My).
 */
export function formatSampleDate(ts: number, lang: Language): string {
  if (lang === "en") {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(ts));
  }
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}

/**
 * Xay TradePlanView tu TradePlan + moc CONFIRM.
 * tp3 = null khi ke hoach cu (truoc TPO) — overlay chi ve TP1/TP2.
 */
export function buildTradePlanView(
  plan: TradePlan,
  confirmTs: number,
  nowMs: number,
  tickSize: number | null,
  lang: Language,
  hasTp3 = true,
): TradePlanView {
  const digits = tickSize === null ? 2 : tickSizeDigits(tickSize);
  const expired = nowMs > plan.expiryTs;
  const tp3 = hasTp3 ? plan.tp3 : null;
  return {
    id: plan.id,
    decisionId: plan.decisionId,
    side: plan.side,
    entry: plan.entry,
    sl: plan.sl,
    tp1: plan.tp1,
    tp2: plan.tp2,
    tp3,
    confirmTs,
    expiryTs: plan.expiryTs,
    expired,
    entryLabel: expired
      ? t(lang, "planOverlay.entryExpired")
      : `Entry ${formatPrice(plan.entry, digits)}`,
    slLabel: `SL ${formatPrice(plan.sl, digits)}`,
    tp1Label: `TP1 ${formatPrice(plan.tp1, digits)}`,
    tp2Label: `TP2 ${formatPrice(plan.tp2, digits)}`,
    tp3Label: tp3 === null ? null : `TP3 ${formatPrice(tp3, digits)}`,
  };
}

/**
 * Xay marker ke hoach tu plan + hit da ghi (§5.2–5.3).
 * - CONFIRM: BUY -> "MUA" duoi nen; SELL -> "BÁN" tren nen.
 * - TP: BUY -> tren nen; SELL -> duoi nen. SL nguoc lai.
 * - SL ghi "SL" (khong ★); TP ghi "★TP1"/"★TP2"/"★TP3".
 */
export function buildPlanMarkers(
  plan: TradePlan,
  confirmTs: number,
  hits: readonly PlanHit[],
  lang: Language,
): PlanHitMarker[] {
  const markers: PlanHitMarker[] = [];
  const isBuy = plan.side === "BUY";
  markers.push({
    time: confirmTs,
    level: "CONFIRM",
    text: isBuy ? t(lang, "planOverlay.buyMarker") : t(lang, "planOverlay.sellMarker"),
    position: isBuy ? "belowBar" : "aboveBar",
    color: isBuy ? PLAN_OVERLAY_COLORS.buyMarker : PLAN_OVERLAY_COLORS.sellMarker,
  });
  for (const hit of hits) {
    const isSl = hit.level === "SL";
    const above = isBuy ? !isSl : isSl;
    markers.push({
      time: hit.hitCandleTs,
      level: hit.level,
      text: isSl ? "SL" : `★${hit.level}`,
      position: above ? "aboveBar" : "belowBar",
      color: PLAN_HIT_MARKER_COLORS[hit.level],
    });
  }
  markers.sort((a, b) => a.time - b.time);
  return markers;
}

/** Chuyen PlanHitMarker sang SeriesMarker cua lightweight-charts (shape 'circle' — §5.4). */
export function toSeriesMarker(marker: PlanHitMarker): SeriesMarker<Time> {
  return {
    time: (marker.time / 1000) as Time,
    position: marker.position,
    color: marker.color,
    shape: "circle",
    text: marker.text,
  };
}

/**
 * Xay spec price line tu TradePlanView (§5.1).
 * Thu tu: Entry, SL, TP1, TP2, TP3 (TP3 bo qua khi null).
 */
export function buildPlanPriceLines(planView: TradePlanView): PlanPriceLineSpec[] {
  const lines: PlanPriceLineSpec[] = [
    {
      level: "entry",
      price: planView.entry,
      color: planView.expired ? PLAN_OVERLAY_COLORS.entryExpired : PLAN_OVERLAY_COLORS.entry,
      title: planView.entryLabel,
      lineStyle: LINE_STYLE_DASHED,
      lineWidth: 1,
    },
    {
      level: "sl",
      price: planView.sl,
      color: PLAN_OVERLAY_COLORS.sl,
      title: planView.slLabel,
      lineStyle: LINE_STYLE_DASHED,
      lineWidth: 1,
    },
    {
      level: "tp1",
      price: planView.tp1,
      color: PLAN_OVERLAY_COLORS.tp1,
      title: planView.tp1Label,
      lineStyle: LINE_STYLE_DASHED,
      lineWidth: 1,
    },
    {
      level: "tp2",
      price: planView.tp2,
      color: PLAN_OVERLAY_COLORS.tp2,
      title: planView.tp2Label,
      lineStyle: LINE_STYLE_DASHED,
      lineWidth: 1,
    },
  ];
  if (planView.tp3 !== null && planView.tp3Label !== null) {
    lines.push({
      level: "tp3",
      price: planView.tp3,
      color: PLAN_OVERLAY_COLORS.tp3,
      title: planView.tp3Label,
      lineStyle: LINE_STYLE_DASHED,
      lineWidth: 1,
    });
  }
  return lines;
}

/**
 * Xay PlanOverlayView day du tu overlay state cua DecisionService +
 * bang thong ke da tinh (§7). Engine goi moi lan overlay doi
 * (CONFIRM/cham/CANCEL/doi cell/start) + moi lan stats doi.
 */
export function buildPlanOverlayView(input: {
  overlay: { plan: TradePlan; confirmTs: number; hits: PlanHit[]; hasTp3: boolean } | null;
  stats: PlanStatsView | null;
  nowMs: number;
  tickSize: number | null;
  symbol: string;
  timeframe: string;
  lang: Language;
}): PlanOverlayView {
  const { overlay, stats, nowMs, tickSize, symbol, timeframe, lang } = input;
  if (overlay === null) {
    return { plan: null, hitMarkers: [], stats, expired: false, symbol, timeframe };
  }
  const planView = buildTradePlanView(
    overlay.plan,
    overlay.confirmTs,
    nowMs,
    tickSize,
    lang,
    overlay.hasTp3,
  );
  return {
    plan: planView,
    hitMarkers: buildPlanMarkers(overlay.plan, overlay.confirmTs, overlay.hits, lang),
    stats,
    expired: nowMs > overlay.plan.expiryTs,
    symbol,
    timeframe,
  };
}

/** Cua so doc thong ke: 90 ngay (D-TPO-05). */
export const PLAN_STATS_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;

/** Mau thong ke: 100 ke hoach CONFIRM gan nhat (D-TPO-05). */
export const PLAN_STATS_SAMPLE_SIZE = 100;

/**
 * Dung TradePlan tu TradePlanRecord doc tu DB.
 * Ke hoach cu (tp3 NULL) -> tp3 tinh theo cong thuc D-TPO-01 de
 * TradePlan van hop le (so), NHUNG hasTp3 = false: detector khong
 * phat hien TP3, overlay khong ve TP3, thong ke dem legacy (§6.2).
 * Khong bao gio dung tp3 tinh lai nay de ve/ghi hit TP3 cho plan cu.
 */
export function tradePlanFromRecord(record: TradePlanRecord): {
  plan: TradePlan;
  hasTp3: boolean;
} {
  const hasTp3 = record.tp3 !== null;
  const tp3 =
    record.tp3 ??
    (record.side === "BUY"
      ? record.entry + 3 * (record.tp1 - record.entry)
      : record.entry - 3 * (record.entry - record.tp1));
  return {
    hasTp3,
    plan: {
      id: record.id,
      decisionId: record.decisionId,
      side: record.side === "SELL" ? "SELL" : "BUY",
      entry: record.entry,
      sl: record.sl,
      tp1: record.tp1,
      tp2: record.tp2,
      tp3,
      rr: record.rr,
      riskAmount: record.riskAmount,
      size: record.size,
      sizeMissingReason:
        record.sizeMissingReason === "SPEC_MISSING"
          ? "SPEC_MISSING"
          : record.sizeMissingReason === "SIZE_REJECTED"
            ? "SIZE_REJECTED"
            : null,
      invalidation: record.invalidation,
      expiryTs: record.expiryTs,
      assumptions: {
        spreadUsd: record.assumptions.spreadUsd,
        slippageUsd: record.assumptions.slippageUsd,
        // Phi = 0 o v1.x (TradePlan.feeUsd: 0 — khong bia phi).
        feeUsd: 0,
        method: record.assumptions.method === "atr-fallback" ? "atr-fallback" : "zone",
        spreadNote: record.assumptions.spreadNote,
      },
      strategyVersion: record.strategyVersion,
    },
  };
}

/**
 * So sanh nong 2 PlanOverlayView — engine bo qua setPlanOverlay khi
 * khong co gi doi (tranh re-render ChartCell moi giay).
 */
export function planOverlayEquals(a: PlanOverlayView | null, b: PlanOverlayView | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.symbol !== b.symbol || a.timeframe !== b.timeframe || a.expired !== b.expired) return false;
  if (a.plan === null || b.plan === null) {
    if (a.plan !== b.plan) return false;
  } else {
    const pa = a.plan;
    const pb = b.plan;
    if (
      pa.id !== pb.id ||
      pa.entry !== pb.entry ||
      pa.sl !== pb.sl ||
      pa.tp1 !== pb.tp1 ||
      pa.tp2 !== pb.tp2 ||
      pa.tp3 !== pb.tp3 ||
      pa.entryLabel !== pb.entryLabel ||
      pa.expired !== pb.expired
    ) {
      return false;
    }
  }
  if (a.hitMarkers.length !== b.hitMarkers.length) return false;
  for (let i = 0; i < a.hitMarkers.length; i += 1) {
    const ma = a.hitMarkers[i];
    const mb = b.hitMarkers[i];
    if (ma === undefined || mb === undefined) return false;
    if (ma.time !== mb.time || ma.level !== mb.level || ma.text !== mb.text) return false;
  }
  if (a.stats === null || b.stats === null) return a.stats === b.stats;
  const sa = a.stats.stats;
  const sb = b.stats.stats;
  return (
    sa.total === sb.total &&
    sa.tp1 === sb.tp1 &&
    sa.tp2 === sb.tp2 &&
    sa.tp3 === sb.tp3 &&
    sa.sl === sb.sl &&
    sa.running === sb.running &&
    sa.cancelled === sb.cancelled &&
    a.stats.sampleFromDate === b.stats.sampleFromDate
  );
}

/**
 * Tim ke hoach ACTIVE de khoi phuc khi start app (§4.2/TPO-08):
 * CONFIRM gan nhat (cung symbol|TF, trong 90 ngay) chua co su kien
 * SL/TP3 va chua bi CANCEL sau do. Ke hoach da ket thuc -> null
 * (khong khoi phuc; CONFIRM moi hon da thay the ke hoach cu hon).
 */
export function findRestorableOverlayPlan(
  store: DecisionEventsStore,
  symbol: string,
  timeframeMinutes: number,
  nowMs: number,
): { plan: TradePlan; confirmTs: number; hits: PlanHit[]; hasTp3: boolean } | null {
  const timeframe = `M${timeframeMinutes}`;
  const fromTs = nowMs - PLAN_STATS_WINDOW_MS;
  let events: DecisionEventRecord[];
  try {
    events = store.listDecisionEvents(symbol, fromTs, nowMs);
  } catch {
    return null;
  }
  const confirms = events
    .filter((e) => e.timeframe === timeframe && e.reasons[0] === "CONFIRM")
    .sort((a, b) => b.ts - a.ts);
  const latest = confirms[0];
  if (latest === undefined) return null;
  const decisionId = `dec-${symbol}-${latest.ts}-${latest.decision}`;
  let plans: { id: string; tp3: number | null }[];
  try {
    plans = store.listTradePlansByDecision(decisionId);
  } catch {
    return null;
  }
  const record = plans[0];
  if (record === undefined) return null;
  // CANCEL sau CONFIRM -> ke hoach da huy, khong khoi phuc.
  for (const e of events) {
    if (e.timeframe !== timeframe) continue;
    if (e.ts <= latest.ts) continue;
    if (e.reasons[0] === "CANCEL") return null;
  }
  let hitEvents: PlanHitEventRecord[];
  try {
    hitEvents = store.listPlanHitEvents(record.id);
  } catch {
    return null;
  }
  // SL hoac TP3 da cham -> ke hoach da ket thuc, khong khoi phuc.
  if (hitEvents.some((h) => h.level === "SL" || h.level === "TP3")) return null;
  let fullRecord;
  try {
    fullRecord = store.getTradePlan(record.id);
  } catch {
    return null;
  }
  if (fullRecord === null) return null;
  const { plan, hasTp3 } = tradePlanFromRecord(fullRecord);
  return {
    plan,
    confirmTs: latest.ts,
    hits: hitEvents.map((h) => ({
      level: h.level as PlanHitLevel,
      hitCandleTs: h.hitCandleTs,
      hitPrice: h.hitPrice,
      ambiguous: h.ambiguous,
    })),
    hasTp3,
  };
}

/**
 * Doc thong ke cham muc tu DB (§6.2/§7) — nguon that duy nhat cho
 * PlanStatsPanel. Khong them method query moi: dung
 * listDecisionEvents + listTradePlansByDecision + listPlanHitEvents.
 *
 * - Lay CONFIRM gan nhat (reasons[0] === "CONFIRM") trong 90 ngay,
 *   cat 100 ke hoach gan nhat theo ts CONFIRM.
 * - decisionId suy ra tu event: `dec-${symbol}-${ts}-${side}`
 *   (cung dinh dang DecisionService.buildPlan dung — xem ADR-0056).
 * - cancelled: co CANCEL sau confirmTs va truoc CONFIRM ke tiep
 *   (cung symbol|TF), hoac co CONFIRM moi hon (bi thay the).
 *   computePlanStats chi dem 'da huy' khi ke hoach chua cham gi
 *   (da cham TP1/SL thi ket qua giu nguyen — D-TPO-06).
 * - Tra null khi chua co CONFIRM nao (panel hien dong empty).
 */
export function buildPlanStatsInput(
  store: DecisionEventsStore,
  symbol: string,
  timeframeMinutes: number,
  nowMs: number,
  lang: Language,
): PlanStatsView | null {
  const timeframe = `M${timeframeMinutes}`;
  const fromTs = nowMs - PLAN_STATS_WINDOW_MS;
  let events: DecisionEventRecord[];
  try {
    events = store.listDecisionEvents(symbol, fromTs, nowMs);
  } catch {
    return null;
  }
  const confirms = events
    .filter((e) => e.timeframe === timeframe && e.reasons[0] === "CONFIRM")
    .sort((a, b) => b.ts - a.ts)
    .slice(0, PLAN_STATS_SAMPLE_SIZE);
  if (confirms.length === 0) return null;

  const inputs: {
    planId: string;
    confirmTs: number;
    hasTp3: boolean;
    hits: { level: PlanHitLevel; hitCandleTs: number }[];
    cancelled: boolean;
  }[] = [];
  for (let i = 0; i < confirms.length; i += 1) {
    const ev = confirms[i];
    if (ev === undefined) continue;
    const decisionId = `dec-${symbol}-${ev.ts}-${ev.decision}`;
    let plans: { id: string; tp3: number | null }[];
    try {
      plans = store.listTradePlansByDecision(decisionId);
    } catch {
      continue;
    }
    const plan = plans[0];
    if (plan === undefined) continue;
    let hitEvents: PlanHitEventRecord[];
    try {
      hitEvents = store.listPlanHitEvents(plan.id);
    } catch {
      hitEvents = [];
    }
    const nextConfirmTs = i === 0 ? null : (confirms[i - 1]?.ts ?? null);
    const cancelled = isPlanCancelled(events, timeframe, ev.ts, nextConfirmTs);
    inputs.push({
      planId: plan.id,
      confirmTs: ev.ts,
      hasTp3: plan.tp3 !== null,
      hits: hitEvents.map((h) => ({
        level: h.level as PlanHitLevel,
        hitCandleTs: h.hitCandleTs,
      })),
      cancelled,
    });
  }
  if (inputs.length === 0) return null;
  const stats = computePlanStats(inputs);
  const sampleFromTs = Math.min(...inputs.map((p) => p.confirmTs));
  return {
    stats,
    symbol,
    timeframe,
    sampleFromDate: formatSampleDate(sampleFromTs, lang),
  };
}

/**
 * Ke hoach bi huy/thay the? Co CANCEL (reasons[0] === "CANCEL")
 * sau confirmTs va truoc CONFIRM ke tiep (cung symbol|TF), hoac co
 * CONFIRM moi hon (bi thay the — §4.2). Chi dung de danh dau
 * 'cancelled' cho computePlanStats (§6.2).
 */
function isPlanCancelled(
  events: readonly DecisionEventRecord[],
  timeframe: string,
  confirmTs: number,
  nextConfirmTs: number | null,
): boolean {
  // Bi thay the boi CONFIRM moi hon -> xu ly nhu CANCEL (§4.2).
  if (nextConfirmTs !== null) return true;
  // Ke hoach moi nhat: chi huy khi co CANCEL sau confirmTs.
  for (const e of events) {
    if (e.timeframe !== timeframe) continue;
    if (e.ts <= confirmTs) continue;
    if (e.reasons[0] === "CANCEL") return true;
  }
  return false;
}
