import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface CmfParams {
  period: number;
}

/**
 * CMF — Chaikin Money Flow — CHI HIEN THI (V11-2, D-24).
 *
 * CMF can khoi luong khop lenh that de tinh dong tien (gia tri vi tri
 * dong cua x volume). Tick volume khong du tin cay cho phep tinh nay
 * nen CMF KHONG duoc tinh trong v1.2: def nay luon tra null, registry
 * danh dau `unavailableReason` va thu vien chi bao tat nut "Them".
 * Neu sau nay co nguon exchange volume cho vang (GD9/MarketAPI) thi
 * moi tinh lai — khong tu y bat tinh tu tick volume.
 */
export const cmfDef: IndicatorDef<CmfParams> = {
  id: "cmf",
  name: "CMF — Chaikin Money Flow",
  placement: "pane",
  defaults: { period: 20 },
  outputs: [{ key: "value", type: "line" }],
  warmup(p: CmfParams): number {
    if (!Number.isInteger(p.period) || p.period < 1) {
      throw new Error(`CMF: period phai la so nguyen >= 1 (nhan duoc ${p.period})`);
    }
    return p.period;
  },
  create(p: CmfParams): IndicatorState {
    if (!Number.isInteger(p.period) || p.period < 1) {
      throw new Error(`CMF: period phai la so nguyen >= 1 (nhan duoc ${p.period})`);
    }
    return {
      update(_c: Candle): { value: number | null } {
        return { value: null };
      },
      commit(_c: Candle): { value: number | null } {
        return { value: null };
      },
    };
  },
};
