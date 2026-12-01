import { describe, expect, it } from "vitest";
import { REGIMES, isRegime } from "./index.js";

describe("Regime — dinh nghia duy nhat 1 lan (R7 C-07)", () => {
  it("co dung 5 che do thi truong", () => {
    expect([...REGIMES]).toEqual(["UPTREND", "DOWNTREND", "RANGE", "HIGH_VOLATILITY", "UNCERTAIN"]);
  });

  it("isRegime chap nhan 5 gia tri, tu choi gia tri khac", () => {
    for (const r of REGIMES) expect(isRegime(r)).toBe(true);
    expect(isRegime("UP")).toBe(false);
    expect(isRegime("uptrend")).toBe(false);
    expect(isRegime("SIDEWAYS")).toBe(false);
    expect(isRegime("")).toBe(false);
    expect(isRegime(null)).toBe(false);
    expect(isRegime(undefined)).toBe(false);
    expect(isRegime(123)).toBe(false);
  });
});
