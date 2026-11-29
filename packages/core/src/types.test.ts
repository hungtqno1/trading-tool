import { describe, expect, it } from "vitest";
import { timeframeToMs } from "./types.js";

describe("timeframeToMs", () => {
  it("doi khung M/H/D ra ms", () => {
    expect(timeframeToMs("M1")).toBe(60_000);
    expect(timeframeToMs("M9")).toBe(540_000);
    expect(timeframeToMs("M45")).toBe(2_700_000);
    expect(timeframeToMs("H1")).toBe(3_600_000);
    expect(timeframeToMs("H4")).toBe(14_400_000);
    expect(timeframeToMs("D1")).toBe(86_400_000);
  });

  it("nem loi khi khung khong ho tro", () => {
    expect(() => timeframeToMs("W1")).toThrow();
    expect(() => timeframeToMs("")).toThrow();
  });
});
