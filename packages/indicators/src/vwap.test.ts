import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { vwapDef } from "./vwap.js";

const DAY1 = Date.UTC(2026, 10, 27);
const DAY2 = Date.UTC(2026, 10, 28);

function candle(ts: number, h: number, l: number, c: number, v: number): Candle {
  return { ts, o: c, h, l, c, v, closed: true };
}

describe("VWAP", () => {
  it("gia tri tinh tay trong phien, reset khi sang ngay UTC moi", () => {
    const st = vwapDef.create({ session: "UTC" });
    // typical: 10, 11, 12; v: 10, 10, 20.
    expect(st.commit(candle(DAY1, 11, 9, 10, 10)).value).toBeCloseTo(10, 12);
    expect(st.commit(candle(DAY1 + 60_000, 12, 10, 11, 10)).value).toBeCloseTo(10.5, 12);
    expect(st.commit(candle(DAY1 + 120_000, 13, 11, 12, 20)).value).toBeCloseTo(11.25, 12);
    // Ngay moi: reset, typical 10, v 5 -> 10.
    expect(st.commit(candle(DAY2, 11, 9, 10, 5)).value).toBeCloseTo(10, 12);
  });

  it("tong volume = 0 -> null; co volume tro lai thi co gia tri", () => {
    const st = vwapDef.create({ session: "UTC" });
    expect(st.commit(candle(DAY1, 11, 9, 10, 0)).value).toBeNull();
    expect(st.commit(candle(DAY1 + 60_000, 13, 11, 12, 10)).value).toBeCloseTo(12, 12);
  });

  it("warmup = 1; update tinh tam theo nen dang chay", () => {
    expect(vwapDef.warmup({ session: "UTC" })).toBe(1);
    const st = vwapDef.create({ session: "UTC" });
    st.commit(candle(DAY1, 11, 9, 10, 10));
    expect(st.update(candle(DAY1 + 60_000, 13, 11, 12, 10)).value).toBeCloseTo(11, 12);
    expect(st.commit(candle(DAY1 + 60_000, 12, 10, 11, 10)).value).toBeCloseTo(10.5, 12);
  });

  it("nen missing khong doi phien, ke ca khi ts cua no la ngay moi", () => {
    const st = vwapDef.create({ session: "UTC" });
    st.commit(candle(DAY1, 11, 9, 10, 10));
    expect(st.commit({ ...candle(DAY2, 11, 9, 10, 10), missing: true }).value).toBeCloseTo(10, 12);
    // Nen that tiep theo van thuoc ngay 1: khong reset.
    expect(st.commit(candle(DAY1 + 60_000, 12, 10, 11, 10)).value).toBeCloseTo(10.5, 12);
  });

  it("validate tham so", () => {
    expect(() => vwapDef.create({ session: "" })).toThrow(/session/);
  });
});
