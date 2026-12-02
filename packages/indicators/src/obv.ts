import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";
import { candleVolumeKind, isVolumeValueUsable } from "@goldpulse/core";

/** OBV khong co tham so (cong thuc chuan, khong can cau hinh). */
export type ObvParams = Record<string, never>;

interface ObvSnapshot {
  prevClose: number | null;
  obv: number;
  last: { value: number | null };
}

function step(s: ObvSnapshot, c: Candle): { out: { value: number | null }; next: ObvSnapshot } {
  const usable = isVolumeValueUsable(candleVolumeKind(c), c.v);
  // Nen dau tien: chua co gia dong truoc de so sanh -> OBV = 0 (chuan:
  // OBV bat dau tu 0, chi cong/tru tu nen thu 2). Nen co volume khong
  // dung duoc -> khong cong/tru, tra null, nhung van cap nhat prevClose
  // de nen sau so sanh voi gia dong moi nhat.
  if (s.prevClose === null) {
    const out = { value: 0 };
    return { out, next: { prevClose: c.c, obv: 0, last: out } };
  }
  if (!usable) {
    const out = { value: null };
    return { out, next: { prevClose: c.c, obv: s.obv, last: out } };
  }
  let obv = s.obv;
  if (c.c > s.prevClose) obv += c.v;
  else if (c.c < s.prevClose) obv -= c.v;
  const out = { value: obv };
  return { out, next: { prevClose: c.c, obv, last: out } };
}

export const obvDef: IndicatorDef<ObvParams> = {
  id: "obv",
  name: "OBV — On-Balance Volume",
  placement: "pane",
  defaults: {},
  outputs: [{ key: "value", type: "line" }],
  warmup(_p: ObvParams): number {
    return 1;
  },
  create(_p: ObvParams): IndicatorState {
    let state: ObvSnapshot = { prevClose: null, obv: 0, last: { value: null } };
    return {
      update(c: Candle): { value: number | null } {
        if (c.missing === true) return { ...state.last };
        return step(state, c).out;
      },
      commit(c: Candle): { value: number | null } {
        if (c.missing === true) return { ...state.last };
        const r = step(state, c);
        state = r.next;
        return r.out;
      },
    };
  },
};
