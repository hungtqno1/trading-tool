import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { smaDef } from "./sma.js";

const BASE = Date.UTC(2026, 10, 27);

function candle(i: number, c: number): Candle {
  return { ts: BASE + (i - 1) * 60_000, o: c, h: c + 1, l: c - 1, c, v: 100, closed: true };
}

describe("SMA", () => {
  it("gia tri tinh tay: SMA(3) tren [10,11,12,13,14] = null,null,11,12,13", () => {
    const st = smaDef.create({ period: 3 });
    const closes = [10, 11, 12, 13, 14];
    const out = closes.map((c, i) => st.commit(candle(i + 1, c)));
    expect(out[0]?.value).toBeNull();
    expect(out[1]?.value).toBeNull();
    expect(out[2]?.value).toBeCloseTo(11, 12);
    expect(out[3]?.value).toBeCloseTo(12, 12);
    expect(out[4]?.value).toBeCloseTo(13, 12);
  });

  it("warmup = period; period 1 tra gia dong ngay nen 1", () => {
    expect(smaDef.warmup({ period: 20 })).toBe(20);
    expect(smaDef.warmup({ period: 3 })).toBe(3);
    const st = smaDef.create({ period: 1 });
    expect(st.commit(candle(1, 42)).value).toBeCloseTo(42, 12);
  });

  it("tham so khac mac dinh: SMA(5) tren 5 nen dau = trung binh", () => {
    const st2 = smaDef.create({ period: 5 });
    let last: Record<string, number | null> = { value: null };
    [10, 11, 12, 13, 14].forEach((c, i) => {
      last = st2.commit(candle(i + 1, c));
    });
    expect(last.value).toBeCloseTo(12, 12);
  });

  it("update khong lam sai commit sau do", () => {
    const st = smaDef.create({ period: 3 });
    [10, 11, 12].forEach((c, i) => st.commit(candle(i + 1, c)));
    expect(st.update(candle(4, 999)).value).toBeCloseTo((11 + 12 + 999) / 3, 9);
    expect(st.update(candle(4, 1)).value).toBeCloseTo((11 + 12 + 1) / 3, 9);
    expect(st.commit(candle(4, 13)).value).toBeCloseTo(12, 12);
  });

  it("nen missing=true duoc bo qua, tra gia tri da biet gan nhat", () => {
    const st = smaDef.create({ period: 3 });
    [10, 11, 12].forEach((c, i) => st.commit(candle(i + 1, c)));
    const missing: Candle = { ...candle(4, 13), missing: true };
    expect(st.commit(missing).value).toBeCloseTo(11, 12);
    expect(st.update({ ...candle(4, 13), missing: true }).value).toBeCloseTo(11, 12);
    // Nen that sau do tinh nhu chua tung co nen missing.
    expect(st.commit(candle(4, 13)).value).toBeCloseTo(12, 12);
  });

  it("validate tham so: period < 1 hoac khong nguyen thi throw", () => {
    expect(() => smaDef.create({ period: 0 })).toThrow(/period/);
    expect(() => smaDef.create({ period: -3 })).toThrow(/period/);
    expect(() => smaDef.create({ period: 2.5 })).toThrow(/period/);
    expect(() => smaDef.warmup({ period: 0 })).toThrow(/period/);
  });
});
