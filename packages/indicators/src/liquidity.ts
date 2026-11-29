import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface LiquidityParams {
  fractal: number;
}

function validateParams(p: LiquidityParams): void {
  if (!Number.isInteger(p.fractal) || p.fractal < 3) {
    throw new Error(`Liquidity: fractal phai la so nguyen >= 3 (nhan duoc ${p.fractal})`);
  }
}

function lastOf(values: number[]): number | null {
  const v = values[values.length - 1];
  return v === undefined ? null : v;
}

interface LiquiditySnapshot {
  candles: Candle[];
  highs: number[];
  lows: number[];
  count: number;
  last: { swingHigh: number | null; swingLow: number | null };
}

type LiquidityOut = { swingHigh: number | null; swingLow: number | null };

function step(
  s: LiquiditySnapshot,
  c: Candle,
  p: LiquidityParams,
): { out: LiquidityOut; next: LiquiditySnapshot } {
  const side = Math.floor(p.fractal / 2);
  const count = s.count + 1;
  const candles = [...s.candles, c].slice(-(2 * side + 2));
  // Quet: muc swing high mat khi nen dong cua tren muc, swing low mat khi dong duoi muc.
  let highs = s.highs.filter((lv) => c.c <= lv);
  let lows = s.lows.filter((lv) => c.c >= lv);
  // Tam duoc xac nhan khi commit nen i+2 (tam = nen thu count - side).
  if (count >= 2 * side + 1) {
    const len = candles.length;
    const center = candles[len - 1 - side];
    if (center !== undefined) {
      let isHigh = true;
      let isLow = true;
      for (let j = 1; j <= side; j++) {
        const left = candles[len - 1 - side - j];
        const right = candles[len - 1 - side + j];
        if (left === undefined || right === undefined) {
          isHigh = false;
          isLow = false;
          break;
        }
        if (!(center.h > left.h && center.h >= right.h)) isHigh = false;
        if (!(center.l < left.l && center.l <= right.l)) isLow = false;
      }
      if (isHigh) highs = [...highs, center.h];
      if (isLow) lows = [...lows, center.l];
    }
  }
  const out: LiquidityOut = { swingHigh: lastOf(highs), swingLow: lastOf(lows) };
  return { out, next: { candles, highs, lows, count, last: out } };
}

export const liquidityDef: IndicatorDef<LiquidityParams> = {
  id: "liquidity",
  name: "Swing High/Low Liquidity",
  placement: "overlay",
  defaults: { fractal: 5 },
  outputs: [
    { key: "swingHigh", type: "line" },
    { key: "swingLow", type: "line" },
  ],
  warmup(p: LiquidityParams): number {
    validateParams(p);
    return 2 * Math.floor(p.fractal / 2) + 1;
  },
  create(p: LiquidityParams): IndicatorState {
    validateParams(p);
    let state: LiquiditySnapshot = {
      candles: [],
      highs: [],
      lows: [],
      count: 0,
      last: { swingHigh: null, swingLow: null },
    };
    return {
      update(c: Candle): LiquidityOut {
        if (c.missing === true) return { ...state.last };
        return step(state, c, p).out;
      },
      commit(c: Candle): LiquidityOut {
        if (c.missing === true) return { ...state.last };
        const r = step(state, c, p);
        state = r.next;
        return r.out;
      },
    };
  },
};
