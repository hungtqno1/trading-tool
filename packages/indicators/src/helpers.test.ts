import { describe, expect, it } from "vitest";
import { bollingerBandwidth, ma9Rsi, movingAverage, percentileRank, rvol } from "./helpers.js";

describe("Helper cham diem v1.2 §5 (V11-2, D-24)", () => {
  it("movingAverage: SMA cua `period` gia tri cuoi; null khi thieu/khong hop le", () => {
    expect(movingAverage([1, 2, 3, 4, 5], 3)).toBe(4);
    expect(movingAverage([1, 2], 3)).toBeNull();
    expect(movingAverage([1, null, 3], 3)).toBeNull();
    expect(movingAverage([1, 2, 3], 0)).toBeNull();
    expect(movingAverage([], 3)).toBeNull();
  });

  it("rvol: volume hien tai / SMA20; null khi thieu du lieu hoac SMA = 0", () => {
    expect(rvol([100, 200, 300, 400], 3)).toBeCloseTo(400 / 300, 6);
    expect(rvol([100, 200, 300, 400])).toBeNull(); // mac dinh period 20, chua du 20 gia tri
    expect(rvol([100, 200, null, 400], 3)).toBeNull();
    expect(rvol([0, 0, 0, 0], 3)).toBeNull();
    expect(rvol([], 3)).toBeNull();
    expect(rvol([100, 200, -5], 3)).toBeNull();
  });

  it("percentileRank: thu hang 0–100 cua gia tri moi nhat trong lookback", () => {
    expect(percentileRank([10, 20, 30, 40, 50])).toBe(100);
    expect(percentileRank([50, 40, 30, 20, 10])).toBe(20);
    expect(percentileRank([10, 20, 30], 2)).toBe(100);
    expect(percentileRank([10, null, 30])).toBe(100);
    expect(percentileRank([10, 20, null])).toBeNull();
    expect(percentileRank([])).toBeNull();
    // Gia tri o giua: 30 trong [40,50,10,20,30] -> 3/5 = 60.
    expect(percentileRank([40, 50, 10, 20, 30])).toBe(60);
  });

  it("ma9Rsi: SMA 9 ky cua RSI; null khi chua du 9 gia tri", () => {
    expect(ma9Rsi([50, 51, 52, 53, 54, 55, 56, 57, 58])).toBe(54);
    expect(ma9Rsi([50, 51, 52, 53, 54, 55, 56, 57])).toBeNull();
    expect(ma9Rsi([50, 51, 52, 53, 54, 55, 56, 57, null])).toBeNull();
  });

  it("bollingerBandwidth: (upper - lower) / middle; null khi thieu hoac middle = 0", () => {
    expect(bollingerBandwidth(110, 100, 90)).toBeCloseTo(0.2, 6);
    expect(bollingerBandwidth(110, 0, 90)).toBeNull();
    expect(bollingerBandwidth(null, 100, 90)).toBeNull();
    expect(bollingerBandwidth(110, 100, null)).toBeNull();
  });
});
