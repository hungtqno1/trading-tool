import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface AtrParams {
  period: number;
}

function validateParams(p: AtrParams): void {
  if (!Number.isInteger(p.period) || p.period < 1) {
    throw new Error(`ATR: period phai la so nguyen >= 1 (nhan duoc ${p.period})`);
  }
}

interface AtrSnapshot {
  count: number;
  prevClose: number | null;
  trSum: number;
  atr: number | null;
  last: { value: number | null };
}

function step(
  s: AtrSnapshot,
  c: Candle,
  p: AtrParams,
): { out: { value: number | null }; next: AtrSnapshot } {
  const count = s.count + 1;
  if (s.prevClose === null) {
    // Nen 1: chua co TR (can gia dong nen truoc) — ADR-0004.
    const out = { value: null };
    return { out, next: { count, prevClose: c.c, trSum: 0, atr: null, last: out } };
  }
  const tr = Math.max(c.h - c.l, Math.abs(c.h - s.prevClose), Math.abs(c.l - s.prevClose));
  let atr: number | null = null;
  let trSum = s.trSum;
  if (count < p.period + 1) {
    trSum = s.trSum + tr;
  } else if (count === p.period + 1) {
    // Seed = trung binh N TR dau (nen 2..N+1).
    atr = (s.trSum + tr) / p.period;
  } else {
    atr = ((s.atr ?? 0) * (p.period - 1) + tr) / p.period;
  }
  const out = { value: atr };
  return { out, next: { count, prevClose: c.c, trSum, atr, last: out } };
}

export const atrDef: IndicatorDef<AtrParams> = {
  id: "atr",
  name: "ATR",
  placement: "pane",
  defaults: { period: 14 },
  outputs: [{ key: "value", type: "line" }],
  warmup(p: AtrParams): number {
    validateParams(p);
    return p.period + 1;
  },
  create(p: AtrParams): IndicatorState {
    validateParams(p);
    let state: AtrSnapshot = {
      count: 0,
      prevClose: null,
      trSum: 0,
      atr: null,
      last: { value: null },
    };
    return {
      update(c: Candle): { value: number | null } {
        if (c.missing === true) return { ...state.last };
        return step(state, c, p).out;
      },
      commit(c: Candle): { value: number | null } {
        if (c.missing === true) return { ...state.last };
        const r = step(state, c, p);
        state = r.next;
        return r.out;
      },
    };
  },
};
