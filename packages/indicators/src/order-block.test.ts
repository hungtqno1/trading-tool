import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import {
  computeOrderBlockZones,
  createOrderBlockZoneTracker,
  orderBlockDef,
} from "./order-block.js";

const BASE = Date.UTC(2026, 10, 27);
const NULL_OB = { buyTop: null, buyBottom: null, sellTop: null, sellBottom: null };

function candle(i: number, o: number, h: number, l: number, c: number): Candle {
  return { ts: BASE + (i - 1) * 60_000, o, h, l, c, v: 100, closed: true };
}
/** Lay phan tu chac chan ton tai (noUncheckedIndexedAccess bat buoc xu ly undefined). */
function at<T>(arr: readonly T[], i: number): T {
  const v = arr[i];
  if (v === undefined) throw new Error(`index ${i} out of range`);
  return v;
}

// ATR(14) = 2 cho toi nen 14 (moi TR = 2). Swing high 20 (tam c10) xac nhan
// o nen 12; swing low 16 (tam c12) xac nhan o nen 14.
const CANDLES = [
  candle(1, 10, 11, 9, 10),
  candle(2, 10, 12, 10, 11),
  candle(3, 11, 13, 11, 12),
  candle(4, 12, 14, 12, 13),
  candle(5, 13, 15, 13, 14),
  candle(6, 14, 16, 14, 15),
  candle(7, 15, 17, 15, 16),
  candle(8, 16, 18, 16, 17),
  candle(9, 17, 19, 17, 18),
  candle(10, 18, 20, 18, 19),
  candle(11, 19, 19, 17, 18),
  candle(12, 18, 18, 16, 17),
  candle(13, 17, 19, 17, 18),
  candle(14, 18, 18, 16, 17),
  candle(15, 17, 22, 20, 21),
  candle(16, 21, 22, 15, 15),
  candle(17, 15, 18, 15, 17),
  candle(18, 17, 19, 16, 18),
  candle(19, 18, 19, 13, 14),
  candle(20, 14, 21, 14, 20),
];

describe("Order Block", () => {
  it("kich ban tinh tay: break len tao OB mua, break xuong tao OB ban, mat hieu luc roi tro ve OB cu", () => {
    const st = orderBlockDef.create({ displacementAtr: 1.5 });
    const out = CANDLES.map((c) => st.commit(c));
    for (let i = 0; i < 14; i++) expect(out[i]).toEqual(NULL_OB);
    // Nen 15: break tren swing high 20, nen giam gan nhat c14 (low 16, high 18),
    // displacement 21-16=5 >= 1.5*ATR(31/14)=3.32 -> OB mua 18/16.
    expect(out[14]).toEqual({ buyTop: 18, buyBottom: 16, sellTop: null, sellBottom: null });
    // Nen 16: close 15 < buyBottom 16 -> OB mua mat; dong thoi break xuong
    // swing low 16, nen tang gan nhat c15 (high 22, low 20), displacement
    // 22-15=7 >= 1.5*ATR -> OB ban 22/20.
    expect(out[15]).toEqual({ buyTop: null, buyBottom: null, sellTop: 22, sellBottom: 20 });
    // Nen 17-18: OB ban 22/20 van hoat dong (swing high 22 xac nhan o nen 17,
    // swing low 15 xac nhan o nen 18).
    expect(out[16]).toEqual({ buyTop: null, buyBottom: null, sellTop: 22, sellBottom: 20 });
    expect(out[17]).toEqual({ buyTop: null, buyBottom: null, sellTop: 22, sellBottom: 20 });
    // Nen 19: break xuong swing low 15, nen tang gan nhat c18 (19/16),
    // displacement 19-14=5 >= 1.5*ATR -> OB ban moi 19/16 (gan nhat).
    expect(out[18]).toEqual({ buyTop: null, buyBottom: null, sellTop: 19, sellBottom: 16 });
    // Nen 20: close 20 > sellTop 19 -> OB ban moi mat, tro ve OB ban cu 22/20.
    expect(out[19]).toEqual({ buyTop: null, buyBottom: null, sellTop: 22, sellBottom: 20 });
  });

  it("displacement khong dat nguong thi khong tao OB", () => {
    const st = orderBlockDef.create({ displacementAtr: 100 });
    const out = CANDLES.map((c) => st.commit(c));
    for (const o of out) expect(o).toEqual(NULL_OB);
  });

  it("warmup = 15; update khong lam sai commit; nen missing duoc bo qua", () => {
    expect(orderBlockDef.warmup({ displacementAtr: 1.5 })).toBe(15);
    const st = orderBlockDef.create({ displacementAtr: 1.5 });
    CANDLES.slice(0, 15).forEach((c) => st.commit(c));
    st.update(candle(16, 21, 99, 1, 15));
    expect(st.commit(at(CANDLES, 15))).toEqual({
      buyTop: null,
      buyBottom: null,
      sellTop: 22,
      sellBottom: 20,
    });
    expect(st.commit({ ...at(CANDLES, 16), missing: true })).toEqual({
      buyTop: null,
      buyBottom: null,
      sellTop: 22,
      sellBottom: 20,
    });
    expect(st.commit(at(CANDLES, 16)).sellTop).toBe(22);
  });

  it("validate tham so", () => {
    expect(() => orderBlockDef.create({ displacementAtr: 0 })).toThrow(/displacementAtr/);
    expect(() => orderBlockDef.create({ displacementAtr: -1 })).toThrow(/displacementAtr/);
  });
});

describe("OrderBlockZoneTracker (V11-4b, tang dan)", () => {
  it("nap tung nen -> zones giong het computeOrderBlockZones (replay) tren cung chuoi", () => {
    const tracker = createOrderBlockZoneTracker({ displacementAtr: 1.5 });
    for (const c of CANDLES) tracker.add(c);
    expect(tracker.zones()).toEqual(computeOrderBlockZones(CANDLES, { displacementAtr: 1.5 }));
    expect(tracker.lastTs()).toBe(at(CANDLES, CANDLES.length - 1).ts);
    // Nap them 1 nen moi: zones van khop replay tren chuoi mo rong.
    const extra = candle(21, 20, 23, 19, 22);
    tracker.add(extra);
    expect(tracker.zones()).toEqual(
      computeOrderBlockZones([...CANDLES, extra], { displacementAtr: 1.5 }),
    );
  });

  it("nen missing duoc bo qua (add tra false, lastTs khong doi); reset ve rong", () => {
    const tracker = createOrderBlockZoneTracker({ displacementAtr: 1.5 });
    for (const c of CANDLES.slice(0, 5)) tracker.add(c);
    expect(tracker.add({ ...at(CANDLES, 5), missing: true })).toBe(false);
    expect(tracker.lastTs()).toBe(at(CANDLES, 4).ts);
    expect(tracker.zones()).toEqual(
      computeOrderBlockZones(CANDLES.slice(0, 5), { displacementAtr: 1.5 }),
    );
    tracker.reset();
    expect(tracker.lastTs()).toBe(0);
    expect(tracker.zones()).toEqual({ buy: [], sell: [] });
    for (const c of CANDLES) tracker.add(c);
    expect(tracker.zones()).toEqual(computeOrderBlockZones(CANDLES, { displacementAtr: 1.5 }));
  });

  it("validate tham so giong computeOrderBlockZones", () => {
    expect(() => createOrderBlockZoneTracker({ displacementAtr: 0 })).toThrow(/displacementAtr/);
  });
});
