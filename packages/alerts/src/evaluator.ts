import type { AlertCondition, AlertOperator, AlertRule } from "./types.js";

/**
 * Anh chup gia tri chi bao tai mot thoi diem, key la defId that trong
 * registry (vd. "ema-cloud", "supertrend", "rsi", "adx"), value la map
 * outputKey -> gia tri (null khi chua du du lieu / warmup).
 */
export interface IndicatorSnapshot {
  [defId: string]: Record<string, number | null>;
}

export interface EvalContext {
  price: number;
  prevPrice: number | null;
  atr: number | null;
  nowMs: number;
  prevNowMs: number | null;
  candleRemainingSec: number;
  indicators: IndicatorSnapshot;
  prevIndicators: IndicatorSnapshot;
  /**
   * Gia tri commit cua nen DA DONG truoc nen dang danh gia (tich hop GD4,
   * xem docs/gd4-rule-spec.md muc 3.2a): dung de nhan giao cat "giu den
   * dong nen". Khong co (vd. nen dau tien chua co nen truoc) thi chi dung
   * duong tick (prevIndicators). Engine cap nhat sau moi lan dong nen.
   */
  prevCandleIndicators?: IndicatorSnapshot;
  prevCandlePrice?: number | null;
}

export type EvalKind = "conditions" | "proximity" | "projected";

export interface EvalResult {
  met: boolean;
  kind: EvalKind | null;
  projected: boolean;
  details: string[];
}

/** Nhan bat buoc gan cho moi du phong giao cat (muc 8). */
export const PROJECTED_LOW_CONFIDENCE_LABEL = "Dự phóng — độ tin cậy thấp";

/**
 * Giai mot operand ve so.
 * - number -> chinh no; "price" -> ctx.price; "atr" -> ctx.atr;
 * - "<defId>.<output>" -> indicators[defId]?.[output];
 * - con lai (ref la, thieu du lieu, gia tri null) -> null.
 */
export function resolveOperand(ref: string | number, ctx: EvalContext): number | null {
  if (typeof ref === "number") return ref;
  if (ref === "price") return ctx.price;
  if (ref === "atr") return ctx.atr;
  const dot = ref.indexOf(".");
  if (dot <= 0 || dot === ref.length - 1) return null;
  const defId = ref.slice(0, dot);
  const output = ref.slice(dot + 1);
  const v = ctx.indicators[defId]?.[output];
  return typeof v === "number" ? v : null;
}

/** Giai operand o tick truoc (phuc vu crossAbove/crossBelow, enter/exitZone, du phong). */
function resolvePrevOperand(ref: string | number, ctx: EvalContext): number | null {
  if (typeof ref === "number") return ref;
  if (ref === "price") return ctx.prevPrice;
  if (ref === "atr") return null; // EvalContext khong mang atr cua tick truoc
  const dot = ref.indexOf(".");
  if (dot <= 0 || dot === ref.length - 1) return null;
  const defId = ref.slice(0, dot);
  const output = ref.slice(dot + 1);
  const v = ctx.prevIndicators[defId]?.[output];
  return typeof v === "number" ? v : null;
}

/**
 * Giai operand tai gia tri commit cua nen da dong truoc (phuc vu giao cat
 * "giu den dong nen", muc 3.2a). "price" -> prevCandlePrice; "atr" khong co
 * trong snapshot nen -> null; "<defId>.<output>" -> prevCandleIndicators.
 */
function resolvePrevCandleOperand(ref: string | number, ctx: EvalContext): number | null {
  if (typeof ref === "number") return ref;
  if (ref === "price") return ctx.prevCandlePrice ?? null;
  if (ref === "atr") return null;
  if (ctx.prevCandleIndicators === undefined) return null;
  const dot = ref.indexOf(".");
  if (dot <= 0 || dot === ref.length - 1) return null;
  const defId = ref.slice(0, dot);
  const output = ref.slice(dot + 1);
  const v = ctx.prevCandleIndicators[defId]?.[output];
  return typeof v === "number" ? v : null;
}

function fmt(v: number | null): string {
  return v === null ? "null" : String(v);
}

function fmtRef(ref: string | number): string {
  return typeof ref === "number" ? String(ref) : ref;
}

function zoneHalfWidth(rule: AlertRule, ctx: EvalContext): number | null {
  if (ctx.atr === null) return null;
  return (rule.proximity?.atrMult ?? 0.3) * ctx.atr;
}

function insideZone(value: number, center: number, halfWidth: number): boolean {
  return Math.abs(value - center) <= halfWidth;
}

interface ConditionOutcome {
  ok: boolean;
  detail: string;
}

function evaluateCondition(
  cond: AlertCondition,
  rule: AlertRule,
  ctx: EvalContext,
): ConditionOutcome {
  const left = resolveOperand(cond.left, ctx);
  const right = resolveOperand(cond.right, ctx);
  const op: AlertOperator = cond.op;
  const base = `${fmtRef(cond.left)} (${fmt(left)}) ${op} ${fmtRef(cond.right)} (${fmt(right)})`;

  const numCmp = (): boolean => {
    if (left === null || right === null) return false;
    switch (op) {
      case ">":
        return left > right;
      case "<":
        return left < right;
      case ">=":
        return left >= right;
      case "<=":
        return left <= right;
      case "==":
        return left === right;
      default:
        return false;
    }
  };

  if (op === ">" || op === "<" || op === ">=" || op === "<=" || op === "==") {
    return { ok: numCmp(), detail: base };
  }

  if (op === "crossAbove" || op === "crossBelow") {
    const prevLeft = resolvePrevOperand(cond.left, ctx);
    const prevRight = resolvePrevOperand(cond.right, ctx);
    // Giao cat muc nen (3.2a): left hien tai da qua right VA left cua nen
    // da dong truoc van o phia ben kia — giao cat xay ra trong nen nay va
    // GIU den hien tai. Nho do dieu kien cross khong chi dung 1 tick roi
    // tat (la ly do preset "Xu huong + Dong luong" khong bao gio du on
    // dinh 3s/3 tick de PRE, va luc dong nen lai CANCEL thay vi CONFIRM).
    const candlePrevLeft = resolvePrevCandleOperand(cond.left, ctx);
    const candlePrevRight = resolvePrevCandleOperand(cond.right, ctx);
    const hasTickPrev = prevLeft !== null && prevRight !== null;
    const hasCandlePrev = candlePrevLeft !== null && candlePrevRight !== null;
    if (left === null || right === null || (!hasTickPrev && !hasCandlePrev)) {
      return {
        ok: false,
        detail: `${base} — thieu gia tri tick truoc (prev ${fmt(prevLeft)} / ${fmt(prevRight)}) va nen truoc (nen dong ${fmt(candlePrevLeft)} / ${fmt(candlePrevRight)})`,
      };
    }
    const tickOk =
      prevLeft !== null &&
      prevRight !== null &&
      (op === "crossAbove"
        ? prevLeft <= prevRight && left > right
        : prevLeft >= prevRight && left < right);
    const candleOk =
      candlePrevLeft !== null &&
      candlePrevRight !== null &&
      (op === "crossAbove"
        ? candlePrevLeft <= candlePrevRight && left > right
        : candlePrevLeft >= candlePrevRight && left < right);
    const ok = tickOk || candleOk;
    return {
      ok,
      detail:
        `${base} — tick truoc ${fmt(prevLeft)} vs ${fmt(prevRight)}` +
        (candleOk && !tickOk
          ? `; giao cat giu trong nen (nen dong truoc ${fmt(candlePrevLeft)} vs ${fmt(candlePrevRight)})`
          : ""),
    };
  }

  // enterZone / exitZone: dai [right - k*ATR, right + k*ATR], k mac dinh 0.3.
  const half = zoneHalfWidth(rule, ctx);
  if (op === "enterZone" || op === "exitZone") {
    if (left === null || right === null || half === null) {
      return { ok: false, detail: `${base} — thieu gia tri hoac ATR (k*ATR = ${fmt(half)})` };
    }
    const prevLeft = resolvePrevOperand(cond.left, ctx);
    if (prevLeft === null) {
      return { ok: false, detail: `${base} — thieu gia tri tick truoc` };
    }
    const nowIn = insideZone(left, right, half);
    const prevIn = insideZone(prevLeft, right, half);
    const ok = op === "enterZone" ? !prevIn && nowIn : prevIn && !nowIn;
    return {
      ok,
      detail: `${base} — dai ±${half} quanh ${right}; tick truoc ${prevIn ? "trong" : "ngoai"} dai, hien tai ${nowIn ? "trong" : "ngoai"} dai`,
    };
  }

  return { ok: false, detail: `${base} — toan tu khong ho tro` };
}

interface ProjectedOutcome {
  projected: boolean;
  detail: string | null;
}

/**
 * Du phong giao cat (muc 8): ngoai suy toc do thu hep gap = left - right.
 * Chi tinh khi gap va prevGap cung dau (chua cat nhau) va |gap| dang giam.
 * etaSec = |gap| / tocDoThuHep; projected = etaSec <= withinSec.
 */
function evaluateProjected(rule: AlertRule, ctx: EvalContext): ProjectedOutcome {
  const proj = rule.projected;
  if (proj === undefined) return { projected: false, detail: null };
  const left = resolveOperand(proj.left, ctx);
  const right = resolveOperand(proj.right, ctx);
  const prevLeft = resolvePrevOperand(proj.left, ctx);
  const prevRight = resolvePrevOperand(proj.right, ctx);
  if (left === null || right === null || prevLeft === null || prevRight === null) {
    return {
      projected: false,
      detail: `${PROJECTED_LOW_CONFIDENCE_LABEL}: thieu gia tri (${proj.left} / ${proj.right})`,
    };
  }
  if (ctx.prevNowMs === null || ctx.nowMs <= ctx.prevNowMs) {
    return {
      projected: false,
      detail: `${PROJECTED_LOW_CONFIDENCE_LABEL}: thieu moc thoi gian tick truoc`,
    };
  }
  const gap = left - right;
  const prevGap = prevLeft - prevRight;
  if (gap === 0 || prevGap === 0 || Math.sign(gap) !== Math.sign(prevGap)) {
    return {
      projected: false,
      detail: `${PROJECTED_LOW_CONFIDENCE_LABEL}: gap ${gap} da doi dau / da cat nhau (prevGap ${prevGap})`,
    };
  }
  const dtSec = (ctx.nowMs - ctx.prevNowMs) / 1000;
  const narrowingPerSec = (Math.abs(prevGap) - Math.abs(gap)) / dtSec;
  if (narrowingPerSec <= 0) {
    return {
      projected: false,
      detail: `${PROJECTED_LOW_CONFIDENCE_LABEL}: gap khong thu hep (|gap| ${Math.abs(gap)} vs |prevGap| ${Math.abs(prevGap)})`,
    };
  }
  const etaSec = Math.abs(gap) / narrowingPerSec;
  const ok = etaSec <= proj.withinSec;
  return {
    projected: ok,
    detail:
      `${PROJECTED_LOW_CONFIDENCE_LABEL}: gap ${proj.left}−${proj.right} = ${gap} ` +
      `thu hep ${narrowingPerSec.toFixed(4)}/s, du kien giao cat sau ~${etaSec.toFixed(1)}s ` +
      `(nguong ${proj.withinSec}s) — ${ok ? "dat" : "chua dat"}`,
  };
}

/**
 * Danh gia mot rule tai mot tick.
 * - Rule khong co dieu kien nao -> met=false.
 * - Dieu kien: AND = tat ca dung, OR = mot dung. Gap null -> dieu kien do false.
 * - Proximity (OR voi dieu kien): |price - zone| <= atrMult * ATR.
 * - Projected (OR voi hai kieu tren): du phong giao cat trong withinSec.
 * Thu tu uu tien kind khi nhieu kieu cung dat: conditions > proximity > projected.
 * Khong import React/Tauri; chay duoc trong Node.
 */
export function evaluateRule(rule: AlertRule, ctx: EvalContext): EvalResult {
  const details: string[] = [];

  if (rule.conditions.length === 0) {
    return {
      met: false,
      kind: null,
      projected: false,
      details: ["Khong co dieu kien nao — rule khong bao gio thoa."],
    };
  }

  const outcomes = rule.conditions.map((c) => evaluateCondition(c, rule, ctx));
  for (const o of outcomes) details.push(o.detail);
  const condMet = rule.logic === "AND" ? outcomes.every((o) => o.ok) : outcomes.some((o) => o.ok);

  let proxMet = false;
  if (rule.proximity !== undefined && ctx.atr !== null) {
    const zoneVal = resolveOperand(rule.proximity.zone, ctx);
    if (zoneVal !== null) {
      const dist = Math.abs(ctx.price - zoneVal);
      const limit = rule.proximity.atrMult * ctx.atr;
      proxMet = dist <= limit;
      details.push(
        `proximity: |price ${ctx.price} - zone ${zoneVal}| = ${dist} ${proxMet ? "<=" : ">"} ${rule.proximity.atrMult} x ATR ${ctx.atr} = ${limit}`,
      );
    } else {
      details.push(`proximity: khong giai duoc zone "${rule.proximity.zone}"`);
    }
  }

  const projOutcome = evaluateProjected(rule, ctx);
  if (projOutcome.detail !== null) details.push(projOutcome.detail);

  const met = condMet || proxMet || projOutcome.projected;
  const kind: EvalKind | null = condMet
    ? "conditions"
    : proxMet
      ? "proximity"
      : projOutcome.projected
        ? "projected"
        : null;

  return { met, kind, projected: projOutcome.projected, details };
}
