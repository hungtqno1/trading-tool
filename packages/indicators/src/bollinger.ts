import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface BollingerParams {
  period: number;
  stdDev: number;
}

function validateParams(p: BollingerParams): void {
  if (!Number.isInteger(p.period) || p.period < 1) {
    throw new Error(`Bollinger: period phai la so nguyen >= 1 (nhan duoc ${p.period})`);
  }
  if (!Number.isFinite(p.stdDev) || p.stdDev < 0) {
    throw new Error(`Bollinger: stdDev phai la so >= 0 (nhan duoc ${p.stdDev})`);
  }
}

interface BollingerSnapshot {
  window: number[];
  count: number;
  last: { upper: number | null; middle: number | null; lower: number | null };
}

type BollingerOut = { upper: number | null; middle: number | null; lower: number | null };

function step(
  s: BollingerSnapshot,
  c: Candle,
  p: BollingerParams,
): { out: BollingerOut; next: BollingerSnapshot } {
  const window = s.window.length >= p.period ? [...s.window.slice(1), c.c] : [...s.window, c.c];
  const count = s.count + 1;
  if (count < p.period) {
    const out: BollingerOut = { upper: null, middle: null, lower: null };
    return { out, next: { window, count, last: out } };
  }
  const mean = window.reduce((a, b) => a + b, 0) / p.period;
  // Do lech chuan QUAN THE (chia cho N).
  const variance = window.reduce((a, b) => a + (b - mean) * (b - mean), 0) / p.period;
  const sd = Math.sqrt(variance);
  const out: BollingerOut = {
    upper: mean + p.stdDev * sd,
    middle: mean,
    lower: mean - p.stdDev * sd,
  };
  return { out, next: { window, count, last: out } };
}

export const bollingerDef: IndicatorDef<BollingerParams> = {
  id: "bollinger",
  name: "Bollinger Bands",
  placement: "overlay",
  defaults: { period: 20, stdDev: 2 },
  outputs: [
    { key: "upper", type: "line" },
    { key: "middle", type: "line" },
    { key: "lower", type: "line" },
  ],
  warmup(p: BollingerParams): number {
    validateParams(p);
    return p.period;
  },
  create(p: BollingerParams): IndicatorState {
    validateParams(p);
    let state: BollingerSnapshot = {
      window: [],
      count: 0,
      last: { upper: null, middle: null, lower: null },
    };
    return {
      update(c: Candle): BollingerOut {
        if (c.missing === true) return { ...state.last };
        return step(state, c, p).out;
      },
      commit(c: Candle): BollingerOut {
        if (c.missing === true) return { ...state.last };
        const r = step(state, c, p);
        state = r.next;
        return r.out;
      },
    };
  },
};
