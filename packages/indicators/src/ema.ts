import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface EmaParams {
  period: number;
}

function validateParams(p: EmaParams): void {
  if (!Number.isInteger(p.period) || p.period < 1) {
    throw new Error(`EMA: period phai la so nguyen >= 1 (nhan duoc ${p.period})`);
  }
}

interface EmaSnapshot {
  seed: number[];
  ema: number | null;
  count: number;
  last: { value: number | null };
}

function step(
  s: EmaSnapshot,
  c: Candle,
  p: EmaParams,
): { out: { value: number | null }; next: EmaSnapshot } {
  const k = 2 / (p.period + 1);
  const count = s.count + 1;
  if (count < p.period) {
    const out = { value: null };
    return { out, next: { seed: [...s.seed, c.c], ema: null, count, last: out } };
  }
  if (count === p.period) {
    const seedSum = s.seed.reduce((a, b) => a + b, 0) + c.c;
    const ema = seedSum / p.period;
    const out = { value: ema };
    return { out, next: { seed: [], ema, count, last: out } };
  }
  const ema = c.c * k + (s.ema ?? 0) * (1 - k);
  const out = { value: ema };
  return { out, next: { seed: [], ema, count, last: out } };
}

export const emaDef: IndicatorDef<EmaParams> = {
  id: "ema",
  name: "EMA — Trung bình động hàm mũ",
  placement: "overlay",
  defaults: { period: 21 },
  outputs: [{ key: "value", type: "line" }],
  warmup(p: EmaParams): number {
    validateParams(p);
    return p.period;
  },
  create(p: EmaParams): IndicatorState {
    validateParams(p);
    let state: EmaSnapshot = { seed: [], ema: null, count: 0, last: { value: null } };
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
