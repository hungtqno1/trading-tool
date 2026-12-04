import { describe, expect, it } from "vitest";
import { analyzeMtf, isOppositeRegime, mtfFactor } from "./index.js";
import { mtfRequiredTimeframes, mtfRowFor } from "./index.js";

describe("mtfRowFor — ma tran khung §3.1 + D-17", () => {
  it("M1–M5 -> thiet lap M15, xu huong H1", () => {
    for (const tf of [1, 3, 5]) {
      expect(mtfRowFor(tf)).toEqual({
        setupTfMinutes: 15,
        trendTfMinutes: 60,
        setupWeight: 0.5,
        trendWeight: 0.5,
        noMtf: false,
      });
    }
  });

  it("M6–M8 -> hang M1–M5 (D-17)", () => {
    for (const tf of [6, 7, 8]) {
      expect(mtfRowFor(tf).setupTfMinutes).toBe(15);
      expect(mtfRowFor(tf).trendTfMinutes).toBe(60);
    }
  });

  it("M9–M20 -> thiet lap H1, xu huong H4", () => {
    for (const tf of [9, 15, 20]) {
      expect(mtfRowFor(tf)).toEqual({
        setupTfMinutes: 60,
        trendTfMinutes: 240,
        setupWeight: 0.5,
        trendWeight: 0.5,
        noMtf: false,
      });
    }
  });

  it("M21–M29 -> hang M9–M20 (D-17)", () => {
    for (const tf of [21, 25, 29]) {
      expect(mtfRowFor(tf).setupTfMinutes).toBe(60);
      expect(mtfRowFor(tf).trendTfMinutes).toBe(240);
    }
  });

  it("M30–H1 -> thiet lap H4, xu huong D1", () => {
    for (const tf of [30, 45, 60]) {
      expect(mtfRowFor(tf)).toEqual({
        setupTfMinutes: 240,
        trendTfMinutes: 1440,
        setupWeight: 0.5,
        trendWeight: 0.5,
        noMtf: false,
      });
    }
  });

  it("H4 -> chi thiet lap D1, F1 trong so con 1,0", () => {
    expect(mtfRowFor(240)).toEqual({
      setupTfMinutes: 1440,
      trendTfMinutes: null,
      setupWeight: 1,
      trendWeight: 0,
      noMtf: false,
    });
  });

  it("D1 -> khong MTF (loai nhom khoi A)", () => {
    expect(mtfRowFor(1440)).toEqual({
      setupTfMinutes: null,
      trendTfMinutes: null,
      setupWeight: 0,
      trendWeight: 0,
      noMtf: true,
    });
  });

  it("mtfRequiredTimeframes tra dung khung can warm-up", () => {
    expect(mtfRequiredTimeframes(15)).toEqual([60, 240]);
    expect(mtfRequiredTimeframes(240)).toEqual([1440]);
    expect(mtfRequiredTimeframes(1440)).toEqual([]);
  });
});

describe("mtfFactor + analyzeMtf — F1/F2 §3.1 + xung dot §3.2", () => {
  it("BUY: UPTREND -> 1; RANGE -> 0,25; DOWNTREND -> 0; HIGH_VOL/UNCERTAIN -> 0", () => {
    expect(mtfFactor("UPTREND", "BUY")).toBe(1);
    expect(mtfFactor("RANGE", "BUY")).toBe(0.25);
    expect(mtfFactor("DOWNTREND", "BUY")).toBe(0);
    expect(mtfFactor("HIGH_VOLATILITY", "BUY")).toBe(0);
    expect(mtfFactor("UNCERTAIN", "BUY")).toBe(0);
    expect(mtfFactor(null, "BUY")).toBe(0);
  });

  it("SELL doi xung: DOWNTREND -> 1; RANGE -> 0,25; UPTREND -> 0", () => {
    expect(mtfFactor("DOWNTREND", "SELL")).toBe(1);
    expect(mtfFactor("RANGE", "SELL")).toBe(0.25);
    expect(mtfFactor("UPTREND", "SELL")).toBe(0);
  });

  it("analyzeMtf: ca 2 khung thuan -> diem 1, khong xung dot", () => {
    const row = mtfRowFor(15);
    expect(analyzeMtf(row, "UPTREND", "UPTREND", "BUY")).toEqual({ score: 1, conflict: false });
    expect(analyzeMtf(row, "DOWNTREND", "DOWNTREND", "SELL")).toEqual({
      score: 1,
      conflict: false,
    });
  });

  it("analyzeMtf: 1 khung RANGE -> diem 0,625, khong xung dot", () => {
    const row = mtfRowFor(15);
    expect(analyzeMtf(row, "UPTREND", "RANGE", "BUY")).toEqual({ score: 0.625, conflict: false });
  });

  it("analyzeMtf: khung thiet lap nguoc chieu -> diem 0,5, xung dot (TC-17 v1.2)", () => {
    const row = mtfRowFor(15);
    const r = analyzeMtf(row, "DOWNTREND", "UPTREND", "BUY");
    expect(r).toEqual({ score: 0.5, conflict: true });
  });

  it("analyzeMtf: H4 chi co F1 — diem nhom = F1", () => {
    const row = mtfRowFor(240);
    expect(analyzeMtf(row, "UPTREND", null, "BUY")).toEqual({ score: 1, conflict: false });
    expect(analyzeMtf(row, "DOWNTREND", null, "BUY")).toEqual({ score: 0, conflict: true });
  });

  it("analyzeMtf: D1 khong MTF — diem 0, khong xung dot", () => {
    const row = mtfRowFor(1440);
    expect(analyzeMtf(row, null, null, "BUY")).toEqual({ score: 0, conflict: false });
  });

  it("isOppositeRegime: HIGH_VOLATILITY/UNCERTAIN khong phai xung dot", () => {
    expect(isOppositeRegime("HIGH_VOLATILITY", "BUY")).toBe(false);
    expect(isOppositeRegime("UNCERTAIN", "SELL")).toBe(false);
    expect(isOppositeRegime("DOWNTREND", "BUY")).toBe(true);
    expect(isOppositeRegime("UPTREND", "SELL")).toBe(true);
    expect(isOppositeRegime(null, "BUY")).toBe(false);
  });
});
