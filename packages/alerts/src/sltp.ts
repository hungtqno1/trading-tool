import type { AlertRule, AlertSide } from "./types.js";

/**
 * SL/TP theo ATR — FR-17 / Giai doan 5 (doc muc 3, muc 7, muc 8).
 *
 * Quy uoc (giong preset GĐ4 "Xu huong + Dong luong", xem presets.ts):
 * - ATR mac dinh la ATR(14) cua packages/indicators (Wilder RMA, warmup 15 nen).
 * - SL = 1,5 x ATR, TP = 3 x ATR tinh tu gia vao (ty le R:R = 2:1).
 * - Chi la GOI Y THAM KHAO de dat canh bao / quan ly rui ro, KHONG phai
 *   khuyen nghi dau tu. Moi thong bao hien thi kem dong
 *   "Khong phai khuyen nghi dau tu."
 * - Module thuan, chay duoc trong Node, khong import React/Tauri.
 */

/** He so SL mac dinh: 1,5 x ATR (preset GĐ4). */
export const DEFAULT_SL_ATR = 1.5;
/** He so TP mac dinh: 3 x ATR (preset GĐ4). */
export const DEFAULT_TP_ATR = 3.0;
/** Chu ky ATR dung cho SL/TP: ATR(14) theo muc 7 cua tai lieu thiet ke. */
export const SLTP_ATR_PERIOD = 14;

export interface SlTpMultipliers {
  slAtr: number;
  tpAtr: number;
}

export interface SlTpSuggestion {
  entryPrice: number;
  side: AlertSide;
  /** Gia tri ATR(14) dung de tinh (don vi gia). */
  atr: number;
  slAtr: number;
  tpAtr: number;
  stopLoss: number;
  takeProfit: number;
  /** Khoang rui ro = |gia vao - SL| (don vi gia). */
  risk: number;
  /** Khoang loi nhuan ky vong = |TP - gia vao| (don vi gia). */
  reward: number;
  /** Ty le loi/ruiro = reward / risk (= tpAtr / slAtr). */
  riskReward: number;
}

function reqPositiveFinite(value: number, name: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} phai la so huu han > 0 (nhan duoc ${value})`);
  }
  return value;
}

/**
 * He so SL/TP cua 1 rule: lay tu rule.riskHint neu co, neu khong dung
 * mac dinh 1,5 / 3,0. Ham dung chung cho preset GĐ4 (presets.ts) va
 * backtest (packages/backtest) de he so khong bi hard-code nhieu noi.
 */
export function riskHintMultipliers(rule: AlertRule): SlTpMultipliers {
  const slAtr = rule.riskHint?.slAtr ?? DEFAULT_SL_ATR;
  const tpAtr = rule.riskHint?.tpAtr ?? DEFAULT_TP_ATR;
  reqPositiveFinite(slAtr, "riskHint.slAtr");
  reqPositiveFinite(tpAtr, "riskHint.tpAtr");
  return { slAtr, tpAtr };
}

/**
 * Tinh goi y SL/TP tu gia vao + ATR.
 * - Tra null khi chua co ATR hop le (atr null, khong huu han, <= 0):
 *   vd. chua du 15 nen warmup ATR(14) — UI hien "chua du du lieu" thay
 *   vi dua ra con so gia.
 * - Throw RangeError khi gia vao hoac he so khong hop le (> 0, huu han).
 * - BUY: SL = gia vao - slAtr*ATR, TP = gia vao + tpAtr*ATR.
 * - SELL: SL = gia vao + slAtr*ATR, TP = gia vao - tpAtr*ATR.
 */
export function suggestSlTp(
  entryPrice: number,
  side: AlertSide,
  atr: number | null | undefined,
  multipliers: SlTpMultipliers = { slAtr: DEFAULT_SL_ATR, tpAtr: DEFAULT_TP_ATR },
): SlTpSuggestion | null {
  reqPositiveFinite(entryPrice, "entryPrice");
  reqPositiveFinite(multipliers.slAtr, "slAtr");
  reqPositiveFinite(multipliers.tpAtr, "tpAtr");
  if (atr === null || atr === undefined || !Number.isFinite(atr) || atr <= 0) {
    return null;
  }
  const slDistance = multipliers.slAtr * atr;
  const tpDistance = multipliers.tpAtr * atr;
  const stopLoss = side === "BUY" ? entryPrice - slDistance : entryPrice + slDistance;
  const takeProfit = side === "BUY" ? entryPrice + tpDistance : entryPrice - tpDistance;
  return {
    entryPrice,
    side,
    atr,
    slAtr: multipliers.slAtr,
    tpAtr: multipliers.tpAtr,
    stopLoss,
    takeProfit,
    risk: slDistance,
    reward: tpDistance,
    riskReward: tpDistance / slDistance,
  };
}

/** Tien ich: goi y SL/TP cho 1 rule (he so lay tu rule.riskHint). */
export function suggestSlTpForRule(
  rule: AlertRule,
  entryPrice: number,
  atr: number | null | undefined,
): SlTpSuggestion | null {
  return suggestSlTp(entryPrice, rule.side, atr, riskHintMultipliers(rule));
}
