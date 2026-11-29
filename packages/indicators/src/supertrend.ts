import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface SupertrendParams {
  atrPeriod: number;
  multiplier: number;
}

function validateParams(p: SupertrendParams): void {
  if (!Number.isInteger(p.atrPeriod) || p.atrPeriod < 1) {
    throw new Error(`SuperTrend: atrPeriod phai la so nguyen >= 1 (nhan duoc ${p.atrPeriod})`);
  }
  if (!Number.isFinite(p.multiplier) || p.multiplier <= 0) {
    throw new Error(`SuperTrend: multiplier phai la so > 0 (nhan duoc ${p.multiplier})`);
  }
}

/** Loi ATR Wilder dung noi bo (giong atr.ts, quy uoc ADR-0004: TR tu nen 2). */
interface AtrCore {
  count: number;
  prevClose: number | null;
  trSum: number;
  atr: number | null;
}

function atrStep(a: AtrCore, c: Candle, period: number): AtrCore {
  const count = a.count + 1;
  if (a.prevClose === null) {
    // Nen 1: chua co TR.
    return { count, prevClose: c.c, trSum: 0, atr: null };
  }
  const tr = Math.max(c.h - c.l, Math.abs(c.h - a.prevClose), Math.abs(c.l - a.prevClose));
  if (count < period + 1) return { count, prevClose: c.c, trSum: a.trSum + tr, atr: null };
  if (count === period + 1) {
    return { count, prevClose: c.c, trSum: a.trSum, atr: (a.trSum + tr) / period };
  }
  return {
    count,
    prevClose: c.c,
    trSum: a.trSum,
    atr: ((a.atr ?? 0) * (period - 1) + tr) / period,
  };
}

interface SupertrendSnapshot {
  atr: AtrCore;
  prevClose: number | null;
  finalUpper: number | null;
  finalLower: number | null;
  trend: number;
  last: { value: number | null; dir: number | null };
}

type SupertrendOut = { value: number | null; dir: number | null };

function step(
  s: SupertrendSnapshot,
  c: Candle,
  p: SupertrendParams,
): { out: SupertrendOut; next: SupertrendSnapshot } {
  const atr = atrStep(s.atr, c, p.atrPeriod);
  const base: SupertrendSnapshot = {
    atr,
    prevClose: c.c,
    finalUpper: s.finalUpper,
    finalLower: s.finalLower,
    trend: s.trend,
    last: s.last,
  };
  if (atr.atr === null) {
    const out: SupertrendOut = { value: null, dir: null };
    return { out, next: { ...base, last: out } };
  }
  const hl2 = (c.h + c.l) / 2;
  const basicUpper = hl2 + p.multiplier * atr.atr;
  const basicLower = hl2 - p.multiplier * atr.atr;
  if (s.finalUpper === null || s.finalLower === null) {
    // Nen dau tien tinh duoc: trend = 1, final = basic.
    const out: SupertrendOut = { value: basicLower, dir: 1 };
    return {
      out,
      next: { ...base, finalUpper: basicUpper, finalLower: basicLower, trend: 1, last: out },
    };
  }
  const prevClose = s.prevClose ?? c.c;
  const finalUpper =
    basicUpper < s.finalUpper || prevClose > s.finalUpper ? basicUpper : s.finalUpper;
  const finalLower =
    basicLower > s.finalLower || prevClose < s.finalLower ? basicLower : s.finalLower;
  let trend = s.trend;
  if (trend === 1 && c.c <= finalUpper) trend = -1;
  else if (trend === -1 && c.c >= finalLower) trend = 1;
  const out: SupertrendOut = { value: trend === 1 ? finalLower : finalUpper, dir: trend };
  return { out, next: { ...base, finalUpper, finalLower, trend, last: out } };
}

export const supertrendDef: IndicatorDef<SupertrendParams> = {
  id: "supertrend",
  name: "SuperTrend",
  placement: "overlay",
  defaults: { atrPeriod: 10, multiplier: 3 },
  outputs: [
    { key: "value", type: "line" },
    { key: "dir", type: "marker" },
  ],
  warmup(p: SupertrendParams): number {
    validateParams(p);
    return p.atrPeriod + 1;
  },
  create(p: SupertrendParams): IndicatorState {
    validateParams(p);
    let state: SupertrendSnapshot = {
      atr: { count: 0, prevClose: null, trSum: 0, atr: null },
      prevClose: null,
      finalUpper: null,
      finalLower: null,
      trend: 1,
      last: { value: null, dir: null },
    };
    return {
      update(c: Candle): SupertrendOut {
        if (c.missing === true) return { ...state.last };
        return step(state, c, p).out;
      },
      commit(c: Candle): SupertrendOut {
        if (c.missing === true) return { ...state.last };
        const r = step(state, c, p);
        state = r.next;
        return r.out;
      },
    };
  },
};
