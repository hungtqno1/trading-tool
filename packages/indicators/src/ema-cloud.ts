import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface EmaCloudParams {
  fast: number;
  slow: number;
}

function validateParams(p: EmaCloudParams): void {
  if (!Number.isInteger(p.fast) || p.fast < 1) {
    throw new Error(`EMA Cloud: fast phai la so nguyen >= 1 (nhan duoc ${p.fast})`);
  }
  if (!Number.isInteger(p.slow) || p.slow < 1) {
    throw new Error(`EMA Cloud: slow phai la so nguyen >= 1 (nhan duoc ${p.slow})`);
  }
}

/** Loi EMA don le dung chung cho 2 duong cua cloud (seed = SMA cua chinh no). */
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

interface EmaCloudSnapshot {
  fast: EmaCore;
  slow: EmaCore;
  count: number;
  last: { fast: number | null; slow: number | null };
}

function step(
  s: EmaCloudSnapshot,
  c: Candle,
  p: EmaCloudParams,
): { out: { fast: number | null; slow: number | null }; next: EmaCloudSnapshot } {
  const fast = emaStep(s.fast, c.c, p.fast);
  const slow = emaStep(s.slow, c.c, p.slow);
  const count = s.count + 1;
  // Moi duong khac null khi chinh no du du lieu (fast tu nen fast,
  // slow tu nen slow); cloud day du tu nen slow (warmup).
  const out = {
    fast: count >= p.fast ? fast.ema : null,
    slow: count >= p.slow ? slow.ema : null,
  };
  return { out, next: { fast, slow, count, last: out } };
}

export const emaCloudDef: IndicatorDef<EmaCloudParams> = {
  id: "ema-cloud",
  name: "Dải EMA (EMA Cloud)",
  placement: "overlay",
  defaults: { fast: 21, slow: 55 },
  outputs: [
    { key: "fast", type: "line" },
    { key: "slow", type: "line" },
  ],
  warmup(p: EmaCloudParams): number {
    validateParams(p);
    return p.slow;
  },
  create(p: EmaCloudParams): IndicatorState {
    validateParams(p);
    const emptyCore: EmaCore = { seed: [], ema: null, count: 0 };
    let state: EmaCloudSnapshot = {
      fast: { ...emptyCore, seed: [] },
      slow: { ...emptyCore, seed: [] },
      count: 0,
      last: { fast: null, slow: null },
    };
    return {
      update(c: Candle): { fast: number | null; slow: number | null } {
        if (c.missing === true) return { ...state.last };
        return step(state, c, p).out;
      },
      commit(c: Candle): { fast: number | null; slow: number | null } {
        if (c.missing === true) return { ...state.last };
        const r = step(state, c, p);
        state = r.next;
        return r.out;
      },
    };
  },
};
