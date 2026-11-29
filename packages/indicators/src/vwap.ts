import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface VwapParams {
  session: string;
}

function validateParams(p: VwapParams): void {
  if (typeof p.session !== "string" || p.session.length === 0) {
    throw new Error(`VWAP: session phai la chuoi khong rong (nhan duoc ${p.session})`);
  }
}

const MS_PER_DAY = 86_400_000;

interface VwapSnapshot {
  day: number | null;
  cumPv: number;
  cumV: number;
  last: { value: number | null };
}

function step(
  s: VwapSnapshot,
  c: Candle,
  _p: VwapParams,
): { out: { value: number | null }; next: VwapSnapshot } {
  const day = Math.floor(c.ts / MS_PER_DAY);
  // Reset khi ngay UTC doi.
  const base = s.day === day ? s : { ...s, day, cumPv: 0, cumV: 0 };
  const typical = (c.h + c.l + c.c) / 3;
  const cumPv = base.cumPv + typical * c.v;
  const cumV = base.cumV + c.v;
  const out = { value: cumV === 0 ? null : cumPv / cumV };
  return { out, next: { day, cumPv, cumV, last: out } };
}

export const vwapDef: IndicatorDef<VwapParams> = {
  id: "vwap",
  name: "VWAP (theo phiên)",
  placement: "overlay",
  defaults: { session: "UTC" },
  outputs: [{ key: "value", type: "line" }],
  warmup(p: VwapParams): number {
    validateParams(p);
    return 1;
  },
  create(p: VwapParams): IndicatorState {
    validateParams(p);
    let state: VwapSnapshot = { day: null, cumPv: 0, cumV: 0, last: { value: null } };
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
