/**
 * Test V11-1 — CreditLedger (L3): ghi nhan credit Twelve Data theo
 * ngay UTC, canh bao khi gan cap 800/ngay, vuot cap thi dung poll
 * silver (Hub dung isExceeded + silverPollingAllowed).
 *
 * Luu y gio: test dung Date.UTC truc tiep — khong phu thuoc mui gio
 * may chay (UTC day key).
 */
import { describe, expect, it } from "vitest";
import {
  CREDIT_WARN_REMAINING_DEFAULT,
  CreditLedger,
  REST_HISTORY_CREDITS_PER_CALL,
  REST_QUOTE_CREDITS_PER_CALL,
  TWELVE_DATA_DAILY_CAP,
  WS_CREDITS_PER_SYMBOL,
  creditCost,
  utcDayKey,
} from "./index.js";

describe("utcDayKey — ngay UTC", () => {
  it("cung ngay UTC -> cung key; qua 00:00 UTC -> key khac (ke ca mui gio +07)", () => {
    const d1 = Date.UTC(2026, 10, 30, 23, 59, 59); // 30/11 06:59 +07
    const d2 = Date.UTC(2026, 11, 1, 0, 0, 1); // 01/12 07:00 +07
    expect(utcDayKey(d1)).toBe("2026-11-30");
    expect(utcDayKey(d2)).toBe("2026-12-01");
    expect(utcDayKey(d1)).not.toBe(utcDayKey(d2));
  });
});

describe("creditCost — bang gia credit (thiet ke §1.4 / R7)", () => {
  it("WS 1 credit/symbol; history 1/lan; quote 1/lan", () => {
    expect(creditCost("twelvedata", "ws-subscribe")).toBe(WS_CREDITS_PER_SYMBOL);
    expect(creditCost("twelvedata", "history")).toBe(REST_HISTORY_CREDITS_PER_CALL);
    expect(creditCost("twelvedata", "quote")).toBe(REST_QUOTE_CREDITS_PER_CALL);
  });

  it("V12-04: history /time_series = 1 credit/symbol theo tai lieu chinh thuc Twelve Data (5 la cua /time_series/cross, provider khong dung)", () => {
    expect(REST_HISTORY_CREDITS_PER_CALL).toBe(1);
    expect(creditCost("twelvedata", "history")).toBe(1);
  });

  it("provider khac Twelve Data khong tinh credit", () => {
    expect(creditCost("alltick", "history")).toBe(0);
    expect(creditCost("binance", "ws-subscribe")).toBe(0);
    expect(creditCost("binance", "history")).toBe(0);
    expect(creditCost("", "history")).toBe(0);
  });

  it("cap hang ngay = 800, nguong canh bao mac dinh con 100", () => {
    expect(TWELVE_DATA_DAILY_CAP).toBe(800);
    expect(CREDIT_WARN_REMAINING_DEFAULT).toBe(100);
  });
});

describe("CreditLedger — ghi nhan + canh bao theo ngay UTC", () => {
  const day = Date.UTC(2026, 11, 1, 12, 0, 0); // 01/12/2026 12:00 UTC

  it("ghi nhan roi doc lai: used/remaining dung, ngay khac rieng biet", () => {
    const ledger = new CreditLedger();
    ledger.record("twelvedata", "XAUUSD", 1, day); // WS 1
    ledger.record("twelvedata", "XAGUSD", 5, day); // history 5
    expect(ledger.usedOn("twelvedata", "2026-12-01")).toBe(6);
    expect(ledger.usedToday("twelvedata", day)).toBe(6);
    expect(ledger.remainingToday("twelvedata", 800, day)).toBe(800 - 6);
    expect(ledger.usedOn("twelvedata", "2026-12-02")).toBe(0);
    expect(ledger.isNearCap("twelvedata", 800, 100, day)).toBe(false);
    expect(ledger.isExceeded("twelvedata", 800, day)).toBe(false);
  });

  it("ngay moi -> so dung reset (khong cong don qua ngay)", () => {
    const ledger = new CreditLedger();
    ledger.record("twelvedata", "XAUUSD", 5, day);
    const nextDay = day + 24 * 60 * 60 * 1000;
    expect(ledger.usedToday("twelvedata", nextDay)).toBe(0);
    expect(ledger.remainingToday("twelvedata", 800, nextDay)).toBe(800);
  });

  it("gan cap (con <= 100) -> nearCap; vuot 800 -> exceeded", () => {
    const ledger = new CreditLedger();
    ledger.record("twelvedata", "XAUUSD", 700, day);
    const usage = ledger.usageToday("twelvedata", 800, 100, day);
    expect(usage).toEqual({ used: 700, remaining: 100, cap: 800, nearCap: true, exceeded: false });
    ledger.record("twelvedata", "XAUUSD", 105, day); // 805
    expect(ledger.isExceeded("twelvedata", 800, day)).toBe(true);
    expect(ledger.usageToday("twelvedata", 800, 100, day).exceeded).toBe(true);
    expect(ledger.remainingToday("twelvedata", 800, day)).toBe(-5); // co the am
  });

  it("nguong canh bao tuy chinh duoc; record() tra ve tong sau khi ghi", () => {
    const ledger = new CreditLedger();
    expect(ledger.record("twelvedata", "XAUUSD", 750, day)).toBe(750);
    expect(ledger.isNearCap("twelvedata", 800, 50, day)).toBe(true); // con 50
    expect(ledger.isNearCap("twelvedata", 800, 10, day)).toBe(false);
  });

  it("provider khac nhau ghi rieng (khong tron lan)", () => {
    const ledger = new CreditLedger();
    ledger.record("twelvedata", "XAUUSD", 5, day);
    ledger.record("alltick", "XAUUSD", 100, day);
    expect(ledger.usedToday("twelvedata", day)).toBe(5);
    expect(ledger.usedToday("alltick", day)).toBe(100);
  });

  it("record sai dau vao -> nem loi; clear xoa het", () => {
    const ledger = new CreditLedger();
    expect(() => ledger.record("", "XAUUSD", 5, day)).toThrow();
    expect(() => ledger.record("twelvedata", "", 5, day)).toThrow();
    expect(() => ledger.record("twelvedata", "XAUUSD", -1, day)).toThrow();
    expect(() => ledger.record("twelvedata", "XAUUSD", Number.NaN, day)).toThrow();
    ledger.record("twelvedata", "XAUUSD", 5, day);
    ledger.clear();
    expect(ledger.usedToday("twelvedata", day)).toBe(0);
  });
});
