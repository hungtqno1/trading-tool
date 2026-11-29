import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface AdxParams {
  period: number;
  threshold: number;
}

function validateParams(p: AdxParams): void {
  if (!Number.isInteger(p.period) || p.period < 1) {
    throw new Error(`ADX: period phai la so nguyen >= 1 (nhan duoc ${p.period})`);
  }
  if (!Number.isFinite(p.threshold)) {
    throw new Error(`ADX: threshold phai la so (nhan duoc ${p.threshold})`);
  }
}

function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

interface AdxSnapshot {
  count: number;
  prev: { h: number; l: number; c: number } | null;
  trBuf: number[];
  plusBuf: number[];
  minusBuf: number[];
  smTr: number | null;
  smPlus: number | null;
  smMinus: number | null;
  dxBuf: number[];
  adx: number | null;
  last: { adx: number | null; plusDi: number | null; minusDi: number | null };
}

type AdxOut = { adx: number | null; plusDi: number | null; minusDi: number | null };

function step(s: AdxSnapshot, c: Candle, p: AdxParams): { out: AdxOut; next: AdxSnapshot } {
  const count = s.count + 1;
  let tr: number;
  let dmPlus: number;
  let dmMinus: number;
  if (s.prev === null) {
    // Nen 1: TR/+DM/-DM = 0 (chua co nen truoc) — ADR-0004.
    tr = 0;
    dmPlus = 0;
    dmMinus = 0;
  } else {
    const upMove = c.h - s.prev.h;
    const downMove = s.prev.l - c.l;
    dmPlus = upMove > 0 && upMove > downMove ? upMove : 0;
    dmMinus = downMove > 0 && downMove > upMove ? downMove : 0;
    tr = Math.max(c.h - c.l, Math.abs(c.h - s.prev.c), Math.abs(c.l - s.prev.c));
  }
  let trBuf = s.trBuf;
  let plusBuf = s.plusBuf;
  let minusBuf = s.minusBuf;
  let smTr = s.smTr;
  let smPlus = s.smPlus;
  let smMinus = s.smMinus;
  let plusDi: number | null = null;
  let minusDi: number | null = null;
  let dx: number | null = null;
  if (count <= p.period) {
    // Giai doan seed: tich luy ca nen 1 (= 0); lam min dau tien tai nen `period`.
    trBuf = [...s.trBuf, tr];
    plusBuf = [...s.plusBuf, dmPlus];
    minusBuf = [...s.minusBuf, dmMinus];
    if (count === p.period) {
      smTr = mean(trBuf);
      smPlus = mean(plusBuf);
      smMinus = mean(minusBuf);
    }
  } else {
    // Wilder update tu seed; DI/DX khac null tu nen period+1.
    smTr = ((s.smTr ?? 0) * (p.period - 1) + tr) / p.period;
    smPlus = ((s.smPlus ?? 0) * (p.period - 1) + dmPlus) / p.period;
    smMinus = ((s.smMinus ?? 0) * (p.period - 1) + dmMinus) / p.period;
    // smoothedTR = 0 chi khi moi TR deu 0 (nen phang): DI = 0.
    plusDi = smTr === 0 ? 0 : (100 * smPlus) / smTr;
    minusDi = smTr === 0 ? 0 : (100 * smMinus) / smTr;
    const diSum = plusDi + minusDi;
    dx = diSum === 0 ? 0 : (100 * Math.abs(plusDi - minusDi)) / diSum;
  }
  let dxBuf = s.dxBuf;
  let adx = s.adx;
  if (dx !== null) {
    if (adx !== null) {
      adx = (adx * (p.period - 1) + dx) / p.period;
    } else {
      dxBuf = [...s.dxBuf, dx];
      if (dxBuf.length === p.period) {
        // Seed ADX = SMA cua `period` gia tri DX dau tien.
        adx = mean(dxBuf);
        dxBuf = [];
      }
    }
  }
  const out: AdxOut = { adx, plusDi, minusDi };
  return {
    out,
    next: {
      count,
      prev: { h: c.h, l: c.l, c: c.c },
      trBuf,
      plusBuf,
      minusBuf,
      smTr,
      smPlus,
      smMinus,
      dxBuf,
      adx,
      last: out,
    },
  };
}

export const adxDef: IndicatorDef<AdxParams> = {
  id: "adx",
  name: "ADX / DMI",
  placement: "pane",
  defaults: { period: 14, threshold: 20 },
  outputs: [
    { key: "adx", type: "line" },
    { key: "plusDi", type: "line" },
    { key: "minusDi", type: "line" },
  ],
  warmup(p: AdxParams): number {
    validateParams(p);
    return 2 * p.period;
  },
  create(p: AdxParams): IndicatorState {
    validateParams(p);
    let state: AdxSnapshot = {
      count: 0,
      prev: null,
      trBuf: [],
      plusBuf: [],
      minusBuf: [],
      smTr: null,
      smPlus: null,
      smMinus: null,
      dxBuf: [],
      adx: null,
      last: { adx: null, plusDi: null, minusDi: null },
    };
    return {
      update(c: Candle): AdxOut {
        if (c.missing === true) return { ...state.last };
        return step(state, c, p).out;
      },
      commit(c: Candle): AdxOut {
        if (c.missing === true) return { ...state.last };
        const r = step(state, c, p);
        state = r.next;
        return r.out;
      },
    };
  },
};
