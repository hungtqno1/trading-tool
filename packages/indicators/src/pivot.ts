import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface PivotParams {
  type: string;
  timeframe: string;
}

function validateParams(p: PivotParams): void {
  if (p.type !== "classic") {
    throw new Error(`Pivot: chi ho tro type "classic" (nhan duoc ${p.type})`);
  }
  if (p.timeframe !== "daily") {
    throw new Error(`Pivot: chi ho tro timeframe "daily" (nhan duoc ${p.timeframe})`);
  }
}

const MS_PER_DAY = 86_400_000;

interface PivotLevels {
  p: number;
  r1: number;
  r2: number;
  r3: number;
  s1: number;
  s2: number;
  s3: number;
}

type PivotOut = {
  p: number | null;
  r1: number | null;
  r2: number | null;
  r3: number | null;
  s1: number | null;
  s2: number | null;
  s3: number | null;
};

const NULL_OUT: PivotOut = { p: null, r1: null, r2: null, r3: null, s1: null, s2: null, s3: null };

function levelsFromDay(h: number, l: number, c: number): PivotLevels {
  const p = (h + l + c) / 3;
  return {
    p,
    r1: 2 * p - l,
    r2: p + (h - l),
    r3: h + 2 * (p - l),
    s1: 2 * p - h,
    s2: p - (h - l),
    s3: l - 2 * (h - p),
  };
}

interface PivotSnapshot {
  day: number | null;
  dayH: number;
  dayL: number;
  dayClose: number;
  levels: PivotLevels | null;
  last: PivotOut;
}

function step(
  s: PivotSnapshot,
  c: Candle,
  _p: PivotParams,
): { out: PivotOut; next: PivotSnapshot } {
  const day = Math.floor(c.ts / MS_PER_DAY);
  if (s.day === null) {
    // Ngay dau tien: chua co ngay truoc -> toan null.
    const out: PivotOut = { ...NULL_OUT };
    return {
      out,
      next: { day, dayH: c.h, dayL: c.l, dayClose: c.c, levels: null, last: out },
    };
  }
  if (day !== s.day) {
    // Ngay moi: muc = H/L/C cua ngay truoc (da dong du).
    const levels = levelsFromDay(s.dayH, s.dayL, s.dayClose);
    const out: PivotOut = { ...levels };
    return {
      out,
      next: { day, dayH: c.h, dayL: c.l, dayClose: c.c, levels, last: out },
    };
  }
  const out: PivotOut = s.levels === null ? { ...NULL_OUT } : { ...s.levels };
  return {
    out,
    next: {
      ...s,
      dayH: Math.max(s.dayH, c.h),
      dayL: Math.min(s.dayL, c.l),
      dayClose: c.c,
      last: out,
    },
  };
}

export const pivotDef: IndicatorDef<PivotParams> = {
  id: "pivot",
  name: "Pivot Points",
  placement: "overlay",
  defaults: { type: "classic", timeframe: "daily" },
  outputs: [
    { key: "p", type: "line" },
    { key: "r1", type: "line" },
    { key: "r2", type: "line" },
    { key: "r3", type: "line" },
    { key: "s1", type: "line" },
    { key: "s2", type: "line" },
    { key: "s3", type: "line" },
  ],
  warmup(p: PivotParams): number {
    validateParams(p);
    return 1;
  },
  create(p: PivotParams): IndicatorState {
    validateParams(p);
    let state: PivotSnapshot = {
      day: null,
      dayH: 0,
      dayL: 0,
      dayClose: 0,
      levels: null,
      last: { ...NULL_OUT },
    };
    return {
      update(c: Candle): PivotOut {
        if (c.missing === true) return { ...state.last };
        return step(state, c, p).out;
      },
      commit(c: Candle): PivotOut {
        if (c.missing === true) return { ...state.last };
        const r = step(state, c, p);
        state = r.next;
        return r.out;
      },
    };
  },
};
