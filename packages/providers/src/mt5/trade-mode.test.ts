/**
 * Test tradeMode -> isDemo (S3 delta is_demo, R3 quyet 07/12, §5.1).
 * Map o 1 ham dung chung (transport + service cung dung) — EA chi
 * tra so tho. Fail-closed: bat cu gia tri nao khac 0/1/2 -> null.
 */

import { describe, expect, it } from "vitest";
import { mt5AccountTypeKey, parseMt5TradeMode, tradeModeToIsDemo } from "./trade-mode.js";

describe("tradeModeToIsDemo — map 3 mode (§5.1)", () => {
  it("0 DEMO -> true (duoc mo khoa)", () => {
    expect(tradeModeToIsDemo(0)).toBe(true);
  });

  it("1 CONTEST -> true (duoc mo khoa — contest giao dich tien ao)", () => {
    expect(tradeModeToIsDemo(1)).toBe(true);
  });

  it("2 REAL -> false (tien that, chan cung)", () => {
    expect(tradeModeToIsDemo(2)).toBe(false);
  });

  it("thieu / null / undefined -> null (chua biet, chan mo khoa)", () => {
    expect(tradeModeToIsDemo(null)).toBeNull();
    expect(tradeModeToIsDemo(undefined)).toBeNull();
  });

  it("gia tri la (3, -1, 0.5, chuoi) -> null (fail-closed)", () => {
    expect(tradeModeToIsDemo(3)).toBeNull();
    expect(tradeModeToIsDemo(-1)).toBeNull();
    expect(tradeModeToIsDemo(0.5)).toBeNull();
    expect(tradeModeToIsDemo("0" as unknown as number)).toBeNull();
  });
});

describe("parseMt5TradeMode — chuan hoa gia tri tho tu EA", () => {
  it("0/1/2 giu nguyen; con lai -> null", () => {
    expect(parseMt5TradeMode(0)).toBe(0);
    expect(parseMt5TradeMode(1)).toBe(1);
    expect(parseMt5TradeMode(2)).toBe(2);
    expect(parseMt5TradeMode(3)).toBeNull();
    expect(parseMt5TradeMode(null)).toBeNull();
    expect(parseMt5TradeMode(undefined)).toBeNull();
    expect(parseMt5TradeMode("1")).toBeNull();
    expect(parseMt5TradeMode(Number.NaN)).toBeNull();
  });
});

describe("mt5AccountTypeKey — nhan loai tai khoan cho UI (§5.1)", () => {
  it("0 -> demo; 1 -> contest; 2 -> real; thieu/la -> unknown", () => {
    expect(mt5AccountTypeKey(0)).toBe("demo");
    expect(mt5AccountTypeKey(1)).toBe("contest");
    expect(mt5AccountTypeKey(2)).toBe("real");
    expect(mt5AccountTypeKey(null)).toBe("unknown");
    expect(mt5AccountTypeKey(undefined)).toBe("unknown");
    expect(mt5AccountTypeKey(9)).toBe("unknown");
  });
});
