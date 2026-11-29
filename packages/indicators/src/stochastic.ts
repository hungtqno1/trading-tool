import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface StochasticParams {
  kPeriod: number;
  dPeriod: number;
  smooth: number;
  overbought: number;
  oversold: number;
}

function validateParams(p: StochasticParams): void {
  if (!Number.isInteger(p.kPeriod) || p.kPeriod < 1) {
    throw new Error(`Stochastic: kPeriod phai la so nguyen >= 1 (nhan duoc ${p.kPeriod})`);
  }
  if (!Number.isInteger(p.smooth) || p.smooth < 1) {
    throw new Error(`Stochastic: smooth phai la so nguyen >= 1 (nhan duoc ${p.smooth})`);
  }
  if (!Number.isInteger(p.dPeriod) || p.dPeriod < 1) {
    throw new Error(`Stochastic: dPeriod phai la so nguyen >= 1 (nhan duoc ${p.dPeriod})`);
  }
  if (
    !Number.isFinite(p.overbought) ||
    !Number.isFinite(p.oversold) ||
    p.overbought <= p.oversold ||
    p.overbought > 100 ||
    p.oversold < 0
  ) {
    throw new Error(
      `Stochastic: can 0 <= oversold < overbought <= 100 (nhan duoc ${p.oversold}/${p.overbought})`,
    );
  }
}

function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

interface StochasticSnapshot {
  win: { h: number; l: number; c: number }[];
  rawKWin: number[];
  kWin: number[];
  count: number;
  last: { k: number | null; d: number | null };
}

type StochasticOut = { k: number | null; d: number | null };

function step(
  s: StochasticSnapshot,
  c: Candle,
  p: StochasticParams,
): { out: StochasticOut; next: StochasticSnapshot } {
  const win =
    s.win.length >= p.kPeriod
      ? [...s.win.slice(1), { h: c.h, l: c.l, c: c.c }]
      : [...s.win, { h: c.h, l: c.l, c: c.c }];
  const count = s.count + 1;
  let rawKWin = s.rawKWin;
  let kWin = s.kWin;
  let k: number | null = null;
  let d: number | null = null;
  if (win.length >= p.kPeriod) {
    let ll = Number.POSITIVE_INFINITY;
    let hh = Number.NEGATIVE_INFINITY;
    for (const w of win) {
      if (w.l < ll) ll = w.l;
      if (w.h > hh) hh = w.h;
    }
    const rawK = hh === ll ? 50 : (100 * (c.c - ll)) / (hh - ll);
    rawKWin = s.rawKWin.length >= p.smooth ? [...s.rawKWin.slice(1), rawK] : [...s.rawKWin, rawK];
    if (rawKWin.length >= p.smooth) {
      k = mean(rawKWin);
      kWin = s.kWin.length >= p.dPeriod ? [...s.kWin.slice(1), k] : [...s.kWin, k];
      if (kWin.length >= p.dPeriod) d = mean(kWin);
    }
  }
  const out: StochasticOut = { k, d };
  return { out, next: { win, rawKWin, kWin, count, last: out } };
}

export const stochasticDef: IndicatorDef<StochasticParams> = {
  id: "stochastic",
  name: "Stochastic",
  placement: "pane",
  defaults: { kPeriod: 14, dPeriod: 3, smooth: 3, overbought: 80, oversold: 20 },
  outputs: [
    { key: "k", type: "line" },
    { key: "d", type: "line" },
  ],
  warmup(p: StochasticParams): number {
    validateParams(p);
    return p.kPeriod + p.smooth + p.dPeriod - 2;
  },
  create(p: StochasticParams): IndicatorState {
    validateParams(p);
    let state: StochasticSnapshot = {
      win: [],
      rawKWin: [],
      kWin: [],
      count: 0,
      last: { k: null, d: null },
    };
    return {
      update(c: Candle): StochasticOut {
        if (c.missing === true) return { ...state.last };
        return step(state, c, p).out;
      },
      commit(c: Candle): StochasticOut {
        if (c.missing === true) return { ...state.last };
        const r = step(state, c, p);
        state = r.next;
        return r.out;
      },
    };
  },
};
