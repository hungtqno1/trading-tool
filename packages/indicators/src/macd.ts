import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface MacdParams {
  fast: number;
  slow: number;
  signal: number;
}

function validateParams(p: MacdParams): void {
  if (!Number.isInteger(p.fast) || p.fast < 1) {
    throw new Error(`MACD: fast phai la so nguyen >= 1 (nhan duoc ${p.fast})`);
  }
  if (!Number.isInteger(p.slow) || p.slow < 1) {
    throw new Error(`MACD: slow phai la so nguyen >= 1 (nhan duoc ${p.slow})`);
  }
  if (!Number.isInteger(p.signal) || p.signal < 1) {
    throw new Error(`MACD: signal phai la so nguyen >= 1 (nhan duoc ${p.signal})`);
  }
}

interface EmaCore {
  seed: number[];
  ema: number | null;
  count: number;
}

function emaStep(core: EmaCore, close: number, period: number): EmaCore {
  const count = core.count + 1;
  if (count < period) return { seed: [...core.seed, close], ema: null, count };
  if (count === period) {
    const seedSum = core.seed.reduce((a, b) => a + b, 0) + close;
    return { seed: [], ema: seedSum / period, count };
  }
  const k = 2 / (period + 1);
  return { seed: [], ema: close * k + (core.ema ?? 0) * (1 - k), count };
}

interface MacdSnapshot {
  fast: EmaCore;
  slow: EmaCore;
  macdSeed: number[];
  signalEma: number | null;
  signalReady: boolean;
  last: { macd: number | null; signal: number | null; histogram: number | null };
}

type MacdOut = { macd: number | null; signal: number | null; histogram: number | null };

function step(s: MacdSnapshot, c: Candle, p: MacdParams): { out: MacdOut; next: MacdSnapshot } {
  const fast = emaStep(s.fast, c.c, p.fast);
  const slow = emaStep(s.slow, c.c, p.slow);
  let macd: number | null = null;
  let macdSeed = s.macdSeed;
  let signalEma = s.signalEma;
  let signalReady = s.signalReady;
  if (fast.ema !== null && slow.ema !== null) {
    macd = fast.ema - slow.ema;
    const kSig = 2 / (p.signal + 1);
    if (!signalReady && macdSeed.length < p.signal) {
      macdSeed = [...macdSeed, macd];
      if (macdSeed.length === p.signal) {
        // Seed = SMA cua `signal` gia tri macd dau tien; seed NAY CHINH LA
        // gia tri signal tai nen nay (dac ta muc 4, ADR-0004).
        signalEma = macdSeed.reduce((a, b) => a + b, 0) / p.signal;
        signalReady = true;
      }
    } else if (signalEma !== null) {
      signalEma = macd * kSig + signalEma * (1 - kSig);
      signalReady = true;
    }
  }
  const signal = signalReady ? signalEma : null;
  const histogram = signal === null || macd === null ? null : macd - signal;
  const out: MacdOut = { macd, signal, histogram };
  return { out, next: { fast, slow, macdSeed, signalEma, signalReady, last: out } };
}

export const macdDef: IndicatorDef<MacdParams> = {
  id: "macd",
  name: "MACD",
  placement: "pane",
  defaults: { fast: 12, slow: 26, signal: 9 },
  outputs: [
    { key: "macd", type: "line" },
    { key: "signal", type: "line" },
    { key: "histogram", type: "histogram" },
  ],
  warmup(p: MacdParams): number {
    validateParams(p);
    return p.slow;
  },
  create(p: MacdParams): IndicatorState {
    validateParams(p);
    const emptyCore: EmaCore = { seed: [], ema: null, count: 0 };
    let state: MacdSnapshot = {
      fast: { ...emptyCore, seed: [] },
      slow: { ...emptyCore, seed: [] },
      macdSeed: [],
      signalEma: null,
      signalReady: false,
      last: { macd: null, signal: null, histogram: null },
    };
    return {
      update(c: Candle): MacdOut {
        if (c.missing === true) return { ...state.last };
        return step(state, c, p).out;
      },
      commit(c: Candle): MacdOut {
        if (c.missing === true) return { ...state.last };
        const r = step(state, c, p);
        state = r.next;
        return r.out;
      },
    };
  },
};
