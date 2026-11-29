import { describe, expect, it } from "vitest";
import { compareSemver, isNewerVersion, parseSemver } from "./semver.js";

describe("parseSemver", () => {
  it("tach MAJOR.MINOR.PATCH co ban", () => {
    expect(parseSemver("0.1.0")).toEqual({ major: 0, minor: 1, patch: 0, pre: [] });
    expect(parseSemver("1.2.3")).toEqual({ major: 1, minor: 2, patch: 3, pre: [] });
  });

  it("tach pre-release va bo qua build metadata", () => {
    expect(parseSemver("0.2.0-rc.1+build.5")).toEqual({
      major: 0,
      minor: 2,
      patch: 0,
      pre: ["rc", "1"],
    });
    expect(parseSemver(" 1.0.0-alpha ")).toEqual({
      major: 1,
      minor: 0,
      patch: 0,
      pre: ["alpha"],
    });
  });

  it("tra null khi sai dinh dang", () => {
    expect(parseSemver("")).toBeNull();
    expect(parseSemver("1.2")).toBeNull();
    expect(parseSemver("v1.2.3")).toBeNull();
    expect(parseSemver("1.2.3.4")).toBeNull();
    expect(parseSemver("a.b.c")).toBeNull();
  });
});

describe("compareSemver", () => {
  it("so sanh major/minor/patch", () => {
    expect(compareSemver("0.2.0", "0.1.0")).toBe(1);
    expect(compareSemver("0.1.0", "0.2.0")).toBe(-1);
    expect(compareSemver("0.1.0", "0.1.0")).toBe(0);
    expect(compareSemver("1.0.0", "0.9.9")).toBe(1);
    expect(compareSemver("0.1.10", "0.1.9")).toBe(1);
  });

  it("ban on dinh moi hon pre-release cung so hieu", () => {
    expect(compareSemver("1.0.0", "1.0.0-rc.1")).toBe(1);
    expect(compareSemver("1.0.0-rc.1", "1.0.0")).toBe(-1);
    expect(compareSemver("1.0.0-alpha", "1.0.0-beta")).toBe(-1);
    expect(compareSemver("1.0.0-rc.1", "1.0.0-rc.2")).toBe(-1);
    expect(compareSemver("1.0.0-rc.2", "1.0.0-rc.10")).toBe(-1);
  });

  it("tra null khi mot trong hai sai dinh dang", () => {
    expect(compareSemver("1.0", "1.0.0")).toBeNull();
    expect(compareSemver("1.0.0", "x")).toBeNull();
  });
});

describe("isNewerVersion", () => {
  it("chi true khi that su moi hon", () => {
    expect(isNewerVersion("0.2.0", "0.1.0")).toBe(true);
    expect(isNewerVersion("0.1.0", "0.1.0")).toBe(false);
    expect(isNewerVersion("0.1.0", "0.2.0")).toBe(false);
    // Pre-release khong phai ban moi so voi ban on dinh cung so hieu.
    expect(isNewerVersion("0.2.0-rc.1", "0.1.0")).toBe(true);
    expect(isNewerVersion("1.0.0-rc.1", "1.0.0")).toBe(false);
  });

  it("tra null khi khong so sanh duoc — nguoi goi khong duoc coi la co ban moi", () => {
    expect(isNewerVersion("moi", "0.1.0")).toBeNull();
    expect(isNewerVersion("0.2.0", "cu")).toBeNull();
  });
});
