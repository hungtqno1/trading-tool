import type { AlertChannel, AlertOperator, AlertRule, AlertSide } from "./types.js";

/**
 * B39 — Sua quy tac canh bao da tao (v0.2.0, D-31).
 *
 * Truoc B39, the canh bao trong tab Canh bao chi co checkbox bat/tat +
 * nut "Xoa canh bao": muon doi nguong phai xoa roi tao lai. File nay la
 * logic thuan (pure) nhan dang quy tac nao sua duoc trong dialog
 * "Tao canh bao" va trich gia tri dien san — dialog chi mo che do sua
 * khi ham nay tra ve ban nhap (draft), con lai thi khong hien nut "Sua".
 *
 * Quy tac sua duoc (3 dang, dung dang dialog tao ra):
 * - "trend-buy" / "trend-sell": dung 4 dieu kien cua preset "Xu huong +
 *   Dong luong" (EMA nhanh/cham + SuperTrend dir + RSI cat MA + ADX > N),
 *   logic AND, side khop voi huong cua dieu kien.
 * - "price": 1 dieu kien duy nhat tren "price" (>= hoac <= so > 0).
 * - "custom": 1 dieu kien duy nhat, ve trai trong danh sach cho phep,
 *   toan tu trong danh sach cho phep, ve phai la so.
 *
 * Quy tac KHONG sua duoc (tra null — giu nut "Sua" an, nguoi dung van
 * xoa roi tao lai nhu truoc): nhieu dieu kien khong dung dang preset,
 * dieu kien co ve phai la dia chi (vd. "rsi.ma") ma dialog tuy chinh
 * khong nhap duoc, hoac rule mang `proximity`/`projected` (dialog khong
 * sua cac truong do — sua dieu kien ma giu nguyen chung se lech nhau).
 */

/** Ve trai dialog "Tuy chinh" cho nhap (gia tri, khong kem nhan). */
export const EDITABLE_CUSTOM_LEFTS: readonly string[] = [
  "price",
  "ema-cloud.fast",
  "ema-cloud.slow",
  "rsi.value",
  "macd.macd",
  "atr.value",
];

/** Toan tu dialog "Tuy chinh" cho nhap. */
export const EDITABLE_CUSTOM_OPS: readonly AlertOperator[] = [
  ">",
  "<",
  ">=",
  "<=",
  "crossAbove",
  "crossBelow",
];

export type RuleEditPreset = "trend-buy" | "trend-sell" | "price" | "custom";

/** Gia tri dialog dien san khi mo che do sua (lay tu quy tac cu). */
export interface RuleEditDraft {
  preset: RuleEditPreset;
  side: AlertSide;
  /** Nguong ADX (chi co o dang xu huong). */
  adxThreshold?: number;
  /** Gia muc tieu (chi co o dang gia). */
  targetPrice?: number;
  /** Dieu kien tuy chinh (chi co o dang tuy chinh). */
  customLeft?: string;
  customOp?: AlertOperator;
  customRight?: number;
  leadTimeSec: number;
  cooldownBars: number;
  channels: AlertChannel[];
}

/** Ep ve phai ve so neu la so (hoac chuoi so); khong ep duoc thi null. */
function asNumber(right: string | number): number | null {
  const n = typeof right === "number" ? right : Number(right);
  return Number.isFinite(n) ? n : null;
}

function isTrendRule(rule: AlertRule): RuleEditDraft | null {
  if (rule.logic !== "AND" || rule.conditions.length !== 4) return null;
  const [ema, st, rsi, adx] = rule.conditions;
  if (
    ema?.left !== "ema-cloud.fast" ||
    ema?.right !== "ema-cloud.slow" ||
    st?.left !== "supertrend.dir" ||
    st?.op !== "==" ||
    rsi?.left !== "rsi.value" ||
    rsi?.right !== "rsi.ma" ||
    adx?.left !== "adx.adx" ||
    adx?.op !== ">"
  ) {
    return null;
  }
  const dir = asNumber(st.right);
  const adxThreshold = adx ? asNumber(adx.right) : null;
  if (adxThreshold === null || adxThreshold <= 0) return null;
  if (ema.op === ">" && dir === 1 && rsi.op === "crossAbove" && rule.side === "BUY") {
    return trendDraft("trend-buy", "BUY", adxThreshold, rule);
  }
  if (ema.op === "<" && dir === -1 && rsi.op === "crossBelow" && rule.side === "SELL") {
    return trendDraft("trend-sell", "SELL", adxThreshold, rule);
  }
  return null;
}

function trendDraft(
  preset: "trend-buy" | "trend-sell",
  side: AlertSide,
  adxThreshold: number,
  rule: AlertRule,
): RuleEditDraft {
  return {
    preset,
    side,
    adxThreshold,
    leadTimeSec: rule.leadTimeSec,
    cooldownBars: rule.cooldownBars,
    channels: [...rule.channels],
  };
}

function isPriceRule(rule: AlertRule): RuleEditDraft | null {
  if (rule.conditions.length !== 1) return null;
  const [c] = rule.conditions;
  if (c?.left !== "price") return null;
  const price = c ? asNumber(c.right) : null;
  if (price === null || price <= 0) return null;
  if (c.op === ">=" && rule.side === "BUY") {
    return {
      preset: "price",
      side: "BUY",
      targetPrice: price,
      leadTimeSec: rule.leadTimeSec,
      cooldownBars: rule.cooldownBars,
      channels: [...rule.channels],
    };
  }
  if (c.op === "<=" && rule.side === "SELL") {
    return {
      preset: "price",
      side: "SELL",
      targetPrice: price,
      leadTimeSec: rule.leadTimeSec,
      cooldownBars: rule.cooldownBars,
      channels: [...rule.channels],
    };
  }
  return null;
}

function isCustomRule(rule: AlertRule): RuleEditDraft | null {
  if (rule.conditions.length !== 1) return null;
  const [c] = rule.conditions;
  if (!c) return null;
  if (!EDITABLE_CUSTOM_LEFTS.includes(c.left)) return null;
  if (!(EDITABLE_CUSTOM_OPS as readonly string[]).includes(c.op)) return null;
  const right = asNumber(c.right);
  if (right === null) return null;
  return {
    preset: "custom",
    side: rule.side,
    customLeft: c.left,
    customOp: c.op,
    customRight: right,
    leadTimeSec: rule.leadTimeSec,
    cooldownBars: rule.cooldownBars,
    channels: [...rule.channels],
  };
}

/**
 * Trich ban nhap sua cho mot quy tac, hoac null neu quy tac do khong
 * sua duoc trong dialog (xem ghi chu dau file).
 */
export function draftRuleEdit(rule: AlertRule): RuleEditDraft | null {
  if (rule.proximity !== undefined || rule.projected !== undefined) return null;
  return isTrendRule(rule) ?? isPriceRule(rule) ?? isCustomRule(rule);
}
