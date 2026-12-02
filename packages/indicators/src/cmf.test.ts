import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { cmfDef } from "./cmf.js";

function candle(ts: number): Candle {
  return { ts, o: 100, h: 101, l: 99, c: 100, v: 1000, closed: true, volumeKind: "exchange" };
}

describe("CMF — chi hien thi 'Khong kha dung' (V11-2, D-24)", () => {
  it("luon tra null — khong tinh tu tick volume", () => {
    const state = cmfDef.create({ period: 20 });
    for (let i = 1; i <= 25; i++) {
      expect(state.commit(candle(i))).toEqual({ value: null });
    }
    expect(state.update(candle(26))).toEqual({ value: null });
  });

  it("warmup = period; validateParams nem period khong hop le", () => {
    expect(cmfDef.warmup({ period: 20 })).toBe(20);
    expect(() => cmfDef.create({ period: 0 })).toThrow();
    expect(() => cmfDef.warmup({ period: -1 })).toThrow();
  });
});
