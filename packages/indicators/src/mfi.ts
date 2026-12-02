import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";
import { candleVolumeKind, isVolumeValueUsable } from "@goldpulse/core";

export interface MfiParams {
  period: number;
}

function validateParams(p: MfiParams): void {
  if (!Number.isInteger(p.period) || p.period < 1) {
    throw new Error(`MFI: period phai la so nguyen >= 1 (nhan duoc ${p.period})`);
  }
}

/** Cung cong thuc RS nhu RSI (rsiFromAverages): ti le dong tien duong/am. */
function mfiFromFlows(positive: number, negative: number): number {
  if (negative === 0 && positive > 0) return 100;
  if (positive === 0 && negative > 0) return 0;
  if (positive === 0 && negative === 0) return 50;
  return 100 - 100 / (1 + positive / negative);
}

interface FlowEntry {
  valid: boolean;
  flow: number;
  /** Chieu dong tien: typical tang -> "pos", giam -> "neg", bang -> "flat" (khong cong vao ben nao — giong quy uoc RSI khi gia khong doi). */
  dir: "pos" | "neg" | "flat";
}

interface MfiSnapshot {
  prevTypical: number | null;
  /** Cua so `period` dong tien gan nhat (1 muc / nen, tu nen thu 2). */
  win: FlowEntry[];
  last: { value: number | null };
}

function step(
  s: MfiSnapshot,
  c: Candle,
  p: MfiParams,
): { out: { value: number | null }; next: MfiSnapshot } {
  const typical = (c.h + c.l + c.c) / 3;
  if (s.prevTypical === null) {
    // Nen dau tien: chua co typical truoc de xac dinh chieu dong tien.
    const out = { value: null };
    return { out, next: { prevTypical: typical, win: [], last: out } };
  }
  const usable = isVolumeValueUsable(candleVolumeKind(c), c.v);
  const flow = typical * c.v;
  const dir: FlowEntry["dir"] = !usable
    ? "flat"
    : typical > s.prevTypical
      ? "pos"
      : typical < s.prevTypical
        ? "neg"
        : "flat";
  const entry: FlowEntry = { valid: usable, flow: usable ? flow : 0, dir };
  const win = [...s.win, entry].slice(-p.period);
  let value: number | null = null;
  if (win.length === p.period && win.every((e) => e.valid)) {
    let positive = 0;
    let negative = 0;
    for (const e of win) {
      if (e.dir === "pos") positive += e.flow;
      else if (e.dir === "neg") negative += e.flow;
    }
    value = mfiFromFlows(positive, negative);
  }
  const out = { value };
  return { out, next: { prevTypical: typical, win, last: out } };
}

export const mfiDef: IndicatorDef<MfiParams> = {
  id: "mfi",
  name: "MFI — Money Flow Index",
  placement: "pane",
  defaults: { period: 14 },
  outputs: [{ key: "value", type: "line" }],
  warmup(p: MfiParams): number {
    validateParams(p);
    return p.period + 1;
  },
  create(p: MfiParams): IndicatorState {
    validateParams(p);
    let state: MfiSnapshot = { prevTypical: null, win: [], last: { value: null } };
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
