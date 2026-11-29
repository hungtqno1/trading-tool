import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface PsarParams {
  af: number;
  step: number;
  max: number;
}

function validateParams(p: PsarParams): void {
  if (!Number.isFinite(p.af) || p.af < 0) {
    throw new Error(`PSAR: af phai la so >= 0 (nhan duoc ${p.af})`);
  }
  if (!Number.isFinite(p.step) || p.step <= 0) {
    throw new Error(`PSAR: step phai la so > 0 (nhan duoc ${p.step})`);
  }
  if (!Number.isFinite(p.max) || p.max <= 0) {
    throw new Error(`PSAR: max phai la so > 0 (nhan duoc ${p.max})`);
  }
  if (p.max < p.step) {
    throw new Error(`PSAR: max (${p.max}) phai >= step (${p.step})`);
  }
}

interface PsarSnapshot {
  count: number;
  first: Candle | null;
  trendUp: boolean;
  sar: number;
  ep: number;
  af: number;
  prevLow1: number;
  prevLow2: number;
  prevHigh1: number;
  prevHigh2: number;
  last: { value: number | null };
}

function step(
  s: PsarSnapshot,
  c: Candle,
  p: PsarParams,
): { out: { value: number | null }; next: PsarSnapshot } {
  if (s.count === 0) {
    const out = { value: null };
    return { out, next: { ...s, first: c, count: 1, last: out } };
  }
  if (s.count === 1) {
    const first = s.first as Candle;
    const trendUp = c.c >= first.c;
    // Khoi tao theo dac ta: af = step (voi mac dinh af = step = 0.02).
    const sar = trendUp ? first.l : first.h;
    const ep = trendUp ? Math.max(first.h, c.h) : Math.min(first.l, c.l);
    const out = { value: sar };
    return {
      out,
      next: {
        ...s,
        count: 2,
        trendUp,
        sar,
        ep,
        af: p.step,
        prevLow1: c.l,
        prevLow2: first.l,
        prevHigh1: c.h,
        prevHigh2: first.h,
        last: out,
      },
    };
  }
  let sar = s.sar + s.af * (s.ep - s.sar);
  let ep = s.ep;
  let af = s.af;
  let trendUp = s.trendUp;
  // Nen tinh dau tien (nen 3) KHONG clamp — khong dung nen 1 lam moc (ADR-0004).
  const isFirstComputed = s.count === 2;
  if (s.trendUp) {
    if (!isFirstComputed) sar = Math.min(sar, s.prevLow1, s.prevLow2);
    if (c.h > ep) {
      ep = c.h;
      af = Math.min(af + p.step, p.max);
    }
    // Dao chieu tren sar DA CLAMP, so sanh BAO GOM BANG (low <= sar).
    if (c.l <= sar) {
      // Dao chieu: sar = ep (ep co the vua duoc cap nhat o tren).
      trendUp = false;
      sar = ep;
      ep = c.l;
      af = p.step;
    }
  } else {
    if (!isFirstComputed) sar = Math.max(sar, s.prevHigh1, s.prevHigh2);
    if (c.l < ep) {
      ep = c.l;
      af = Math.min(af + p.step, p.max);
    }
    // Dao chieu tren sar DA CLAMP, so sanh BAO GOM BANG (high >= sar).
    if (c.h >= sar) {
      trendUp = true;
      sar = ep;
      ep = c.h;
      af = p.step;
    }
  }
  const out = { value: sar };
  return {
    out,
    next: {
      ...s,
      count: s.count + 1,
      trendUp,
      sar,
      ep,
      af,
      prevLow1: c.l,
      prevLow2: s.prevLow1,
      prevHigh1: c.h,
      prevHigh2: s.prevHigh1,
      last: out,
    },
  };
}

export const psarDef: IndicatorDef<PsarParams> = {
  id: "psar",
  name: "Parabolic SAR",
  placement: "overlay",
  defaults: { af: 0.02, step: 0.02, max: 0.2 },
  outputs: [{ key: "value", type: "marker" }],
  warmup(p: PsarParams): number {
    validateParams(p);
    return 2;
  },
  create(p: PsarParams): IndicatorState {
    validateParams(p);
    let state: PsarSnapshot = {
      count: 0,
      first: null,
      trendUp: true,
      sar: 0,
      ep: 0,
      af: p.step,
      prevLow1: 0,
      prevLow2: 0,
      prevHigh1: 0,
      prevHigh2: 0,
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
