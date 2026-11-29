import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { emaDef } from "./ema.js";

const BASE = Date.UTC(2026, 10, 27);

function candle(i: number, c: number): Candle {
  return { ts: BASE + (i - 1) * 60_000, o: c, h: c + 1, l: c - 1, c, v: 100, closed: true };
}

describe("EMA", () => {
  it("gia tri tinh tay: EMA(3) k=0.5, seed=SMA(3)=11, sau do 12,13,14", () => {
    const st = emaDef.create({ period: 3 });
    const out = [10, 11, 12, 13, 14, 15].map((c, i) => st.commit(candle(i + 1, c)));
    expect(out[0]?.value).toBeNull();
    expect(out[1]?.value).toBeNull();
    expect(out[2]?.value).toBeCloseTo(11, 12);
    expect(out[3]?.value).toBeCloseTo(12, 12);
    expect(out[4]?.value).toBeCloseTo(13, 12);
    expect(out[5]?.value).toBeCloseTo(14, 12);
  });

  it("warmup = period; period 1 tra gia dong", () => {
    expect(emaDef.warmup({ period: 21 })).toBe(21);
    const st = emaDef.create({ period: 1 });
    expect(st.commit(candle(1, 42)).value).toBeCloseTo(42, 12);
  });

  it("tham so khac mac dinh: EMA(2) k=2/3, seed=10.5 roi 11.5", () => {
    const st = emaDef.create({ period: 2 });
    const out = [10, 11, 12].map((c, i) => st.commit(candle(i + 1, c)));
    expect(out[0]?.value).toBeNull();
    expect(out[1]?.value).toBeCloseTo(10.5, 12);
    expect(out[2]?.value).toBeCloseTo(11.5, 12);
  });

  it("update nhieu bien the khong lam sai commit sau do", () => {
    const st = emaDef.create({ period: 3 });
    [10, 11, 12].forEach((c, i) => st.commit(candle(i + 1, c)));
    st.update(candle(4, 999));
    st.update(candle(4, 1));
    expect(st.commit(candle(4, 13)).value).toBeCloseTo(12, 12);
  });

  it("nen missing duoc bo qua", () => {
    const st = emaDef.create({ period: 3 });
    [10, 11, 12].forEach((c, i) => st.commit(candle(i + 1, c)));
    expect(st.commit({ ...candle(4, 13), missing: true }).value).toBeCloseTo(11, 12);
    expect(st.commit(candle(4, 13)).value).toBeCloseTo(12, 12);
  });

  it("validate tham so", () => {
    expect(() => emaDef.create({ period: 0 })).toThrow(/period/);
    expect(() => emaDef.create({ period: 1.5 })).toThrow(/period/);
  });
});
