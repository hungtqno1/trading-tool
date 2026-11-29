import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface RsiParams {
  period: number;
  overbought: number;
  oversold: number;
  signalMa: number;
}

function validateParams(p: RsiParams): void {
  if (!Number.isInteger(p.period) || p.period < 1) {
    throw new Error(`RSI: period phai la so nguyen >= 1 (nhan duoc ${p.period})`);
  }
  if (!Number.isInteger(p.signalMa) || p.signalMa < 1) {
    throw new Error(`RSI: signalMa phai la so nguyen >= 1 (nhan duoc ${p.signalMa})`);
  }
  if (
    !Number.isFinite(p.overbought) ||
    !Number.isFinite(p.oversold) ||
    p.overbought <= p.oversold ||
    p.overbought > 100 ||
    p.oversold < 0
  ) {
    throw new Error(
      `RSI: can 0 <= oversold < overbought <= 100 (nhan duoc ${p.oversold}/${p.overbought})`,
    );
  }
}

function rsiFromAverages(avgGain: number, avgLoss: number): number {
  if (avgLoss === 0 && avgGain > 0) return 100;
  if (avgGain === 0 && avgLoss > 0) return 0;
  if (avgGain === 0 && avgLoss === 0) return 50;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

interface RsiSnapshot {
  count: number;
  prevClose: number | null;
  gainSum: number;
  lossSum: number;
  avgGain: number | null;
  avgLoss: number | null;
  rsiWin: number[];
  last: { value: number | null; ma: number | null };
}

type RsiOut = { value: number | null; ma: number | null };

function step(s: RsiSnapshot, c: Candle, p: RsiParams): { out: RsiOut; next: RsiSnapshot } {
  if (s.prevClose === null) {
    const out: RsiOut = { value: null, ma: null };
    return {
      out,
      next: { ...s, prevClose: c.c, count: 1, last: out },
    };
  }
  const change = c.c - s.prevClose;
  const gain = Math.max(change, 0);
  const loss = Math.max(-change, 0);
  const changeNo = s.count; // so lan thay doi tinh toi nen nay
  const count = s.count + 1;
  let avgGain = s.avgGain;
  let avgLoss = s.avgLoss;
  let gainSum = s.gainSum;
  let lossSum = s.lossSum;
  let value: number | null = null;
  if (changeNo < p.period) {
    gainSum = s.gainSum + gain;
    lossSum = s.lossSum + loss;
  } else if (changeNo === p.period) {
    avgGain = (s.gainSum + gain) / p.period;
    avgLoss = (s.lossSum + loss) / p.period;
    value = rsiFromAverages(avgGain, avgLoss);
  } else {
    avgGain = ((s.avgGain ?? 0) * (p.period - 1) + gain) / p.period;
    avgLoss = ((s.avgLoss ?? 0) * (p.period - 1) + loss) / p.period;
    value = rsiFromAverages(avgGain, avgLoss);
  }
  let rsiWin = s.rsiWin;
  let ma: number | null = null;
  if (value !== null) {
    rsiWin = s.rsiWin.length >= p.signalMa ? [...s.rsiWin.slice(1), value] : [...s.rsiWin, value];
    if (rsiWin.length >= p.signalMa) {
      ma = rsiWin.reduce((a, b) => a + b, 0) / p.signalMa;
    }
  }
  const out: RsiOut = { value, ma };
  return {
    out,
    next: { count, prevClose: c.c, gainSum, lossSum, avgGain, avgLoss, rsiWin, last: out },
  };
}

export const rsiDef: IndicatorDef<RsiParams> = {
  id: "rsi",
  name: "RSI",
  placement: "pane",
  defaults: { period: 14, overbought: 70, oversold: 30, signalMa: 9 },
  outputs: [
    { key: "value", type: "line" },
    { key: "ma", type: "line" },
  ],
  warmup(p: RsiParams): number {
    validateParams(p);
    return p.period + 1;
  },
  create(p: RsiParams): IndicatorState {
    validateParams(p);
    let state: RsiSnapshot = {
      count: 0,
      prevClose: null,
      gainSum: 0,
      lossSum: 0,
      avgGain: null,
      avgLoss: null,
      rsiWin: [],
      last: { value: null, ma: null },
    };
    return {
      update(c: Candle): RsiOut {
        if (c.missing === true) return { ...state.last };
        return step(state, c, p).out;
      },
      commit(c: Candle): RsiOut {
        if (c.missing === true) return { ...state.last };
        const r = step(state, c, p);
        state = r.next;
        return r.out;
      },
    };
  },
};
