import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";
import { candleVolumeKind, isVolumeValueUsable } from "@goldpulse/core";

export interface VolumeParams {
  /** Ky SMA cua volume (mac dinh 20 — khop RVOL = volume/SMA20 o doc v1.2 §5). */
  period: number;
}

function validateParams(p: VolumeParams): void {
  if (!Number.isInteger(p.period) || p.period < 1) {
    throw new Error(`Volume: period phai la so nguyen >= 1 (nhan duoc ${p.period})`);
  }
}

interface VolumeSnapshot {
  /** Cua so volume hop le gan nhat (null = nen co volume khong dung duoc). */
  win: (number | null)[];
  last: { value: number | null; sma: number | null };
}

type VolumeOut = { value: number | null; sma: number | null };

function step(
  s: VolumeSnapshot,
  c: Candle,
  p: VolumeParams,
): { out: VolumeOut; next: VolumeSnapshot } {
  const usable = isVolumeValueUsable(candleVolumeKind(c), c.v);
  const value: number | null = usable ? c.v : null;
  const win = [...s.win, value].slice(-p.period);
  // SMA chi hop le khi du `period` nen gan nhat deu co volume dung duoc
  // (nguyen tac nghiem ngat V11-2: khong trung binh qua nen thieu volume).
  let sma: number | null = null;
  if (win.length === p.period && win.every((v) => v !== null)) {
    sma = (win as number[]).reduce((a, b) => a + b, 0) / p.period;
  }
  const out: VolumeOut = { value, sma };
  return { out, next: { win, last: out } };
}

export const volumeDef: IndicatorDef<VolumeParams> = {
  id: "volume",
  name: "Volume",
  placement: "pane",
  defaults: { period: 20 },
  outputs: [
    { key: "value", type: "histogram" },
    { key: "sma", type: "line" },
  ],
  warmup(p: VolumeParams): number {
    validateParams(p);
    return p.period;
  },
  create(p: VolumeParams): IndicatorState {
    validateParams(p);
    let state: VolumeSnapshot = { win: [], last: { value: null, sma: null } };
    return {
      update(c: Candle): VolumeOut {
        if (c.missing === true) return { ...state.last };
        return step(state, c, p).out;
      },
      commit(c: Candle): VolumeOut {
        if (c.missing === true) return { ...state.last };
        const r = step(state, c, p);
        state = r.next;
        return r.out;
      },
    };
  },
};
