import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface SmaParams {
  period: number;
}

function validateParams(p: SmaParams): void {
  if (!Number.isInteger(p.period) || p.period < 1) {
    throw new Error(`SMA: period phai la so nguyen >= 1 (nhan duoc ${p.period})`);
  }
}

interface SmaSnapshot {
  window: number[];
  sum: number;
  count: number;
  last: { value: number | null };
}

function step(
  s: SmaSnapshot,
  c: Candle,
  p: SmaParams,
): { out: { value: number | null }; next: SmaSnapshot } {
  const dropped = s.window.length >= p.period ? s.window[0] : undefined;
  const window = dropped === undefined ? [...s.window, c.c] : [...s.window.slice(1), c.c];
  const sum = s.sum + c.c - (dropped ?? 0);
  const count = s.count + 1;
  const out = { value: count >= p.period ? sum / p.period : null };
  return { out, next: { window, sum, count, last: out } };
}

export const smaDef: IndicatorDef<SmaParams> = {
  id: "sma",
  name: "SMA — Trung bình động giản đơn",
  placement: "overlay",
  defaults: { period: 20 },
  outputs: [{ key: "value", type: "line" }],
  warmup(p: SmaParams): number {
    validateParams(p);
    return p.period;
  },
  create(p: SmaParams): IndicatorState {
    validateParams(p);
    let state: SmaSnapshot = { window: [], sum: 0, count: 0, last: { value: null } };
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
