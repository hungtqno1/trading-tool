/**
 * Test UI Execution GD8 — chi test logic thuan (helper format +
 * journalTradesToCsv), khong render React (vitest chay moi truong node,
 * khong co DOM).
 */
import { describe, expect, it } from "vitest";
import type { JournalTrade } from "@goldpulse/execution";
import { journalTradesToCsv } from "../engine/executionStore.js";
import {
  formatDateTime,
  formatPct,
  formatPrice,
  formatProfitFactor,
  formatRr,
  formatUsd,
  priceDistance,
  secondsRemaining,
  shortOrderId,
  sideLabel,
  stateLabel,
} from "./execution-format.js";

function makeTrade(overrides: Partial<JournalTrade>): JournalTrade {
  return {
    id: "trade-1",
    clientOrderId: "gp-0123456789abcdef-1",
    ticket: "paper-1",
    symbol: "XAUUSD",
    side: "BUY",
    entryTs: Date.UTC(2026, 10, 30, 4, 0, 0),
    exitTs: Date.UTC(2026, 10, 30, 5, 0, 0),
    entryPrice: 4000,
    exitPrice: 4010,
    volume: 0.1,
    pnl: 100,
    pnlR: 2,
    fees: 0,
    sl: 3990,
    tp: 4020,
    isPaper: true,
    isAdminTest: false,
    isExternal: false,
    ruleId: "rule-1",
    note: null,
    createdAt: Date.UTC(2026, 10, 30, 4, 0, 0),
    ...overrides,
  };
}

describe("formatUsd", () => {
  it("dinh dang USD 2 chu so thap phan", () => {
    expect(formatUsd(1234.5)).toBe("$1,234.50");
    expect(formatUsd(-12)).toBe("-$12.00");
    expect(formatUsd(0)).toBe("$0.00");
  });

  it("null/undefined/NaN tra —", () => {
    expect(formatUsd(null)).toBe("—");
    expect(formatUsd(undefined)).toBe("—");
    expect(formatUsd(Number.NaN)).toBe("—");
  });
});

describe("formatPrice", () => {
  it("2 chu so thap phan, null tra —", () => {
    expect(formatPrice(4000)).toBe("4000.00");
    expect(formatPrice(4000.123)).toBe("4000.12");
    expect(formatPrice(null)).toBe("—");
    expect(formatPrice(undefined)).toBe("—");
  });
});

describe("formatPct", () => {
  it("ty le 0..1 thanh % 1 chu so", () => {
    expect(formatPct(0.123)).toBe("12.3%");
    expect(formatPct(0)).toBe("0.0%");
    expect(formatPct(null)).toBe("—");
  });
});

describe("formatProfitFactor", () => {
  it("null -> —, Infinity -> ∞, so thuong 2 chu so", () => {
    expect(formatProfitFactor(null)).toBe("—");
    expect(formatProfitFactor(Number.POSITIVE_INFINITY)).toBe("∞");
    expect(formatProfitFactor(1.5)).toBe("1.50");
  });
});

describe("formatRr", () => {
  it("R:R = |TP-entry|/|entry-SL|", () => {
    expect(formatRr(100, 99, 102)).toBe("2.00:1");
    expect(formatRr(100, 101, 98)).toBe("2.00:1");
    expect(formatRr(4000, 3990, 4020)).toBe("2.00:1");
  });

  it("thieu SL/TP hoac entry == SL thi null", () => {
    expect(formatRr(100, null, 102)).toBeNull();
    expect(formatRr(100, 99, null)).toBeNull();
    expect(formatRr(100, 100, 102)).toBeNull();
  });
});

describe("priceDistance", () => {
  it("khoang cach tuyet doi", () => {
    expect(priceDistance(100, 99)).toBe(1);
    expect(priceDistance(99, 100)).toBe(1);
    expect(priceDistance(null, 100)).toBeNull();
    expect(priceDistance(100, undefined)).toBeNull();
  });
});

describe("shortOrderId", () => {
  it("8 dau + … + 4 cuoi", () => {
    expect(shortOrderId("abcdefghijklmnop")).toBe("abcdefgh…mnop");
  });

  it("id ngan giu nguyen", () => {
    expect(shortOrderId("abc")).toBe("abc");
    expect(shortOrderId("123456789012")).toBe("123456789012");
  });
});

describe("formatDateTime", () => {
  it("gio Asia/Ho_Chi_Minh (12:00 gio VN), null tra —", () => {
    // 2026-11-30 05:00 UTC = 12:00 gio VN. Thu tu ngay/gio theo Intl cua
    // runtime (giong ALERT_TIME o RightPanel) nen chi khang dinh phan gio
    // va ngay/thang co mat, khong cung dinh dang chuoi.
    const out = formatDateTime(Date.UTC(2026, 10, 30, 5, 0, 0));
    expect(out).toContain("12:00:00");
    expect(out).toContain("30");
    expect(out).toContain("11");
    expect(formatDateTime(null)).toBe("—");
  });
});

describe("secondsRemaining", () => {
  it("lam tron len, khong am", () => {
    expect(secondsRemaining(30_000, 10_000)).toBe(20);
    expect(secondsRemaining(30_500, 10_000)).toBe(21);
    expect(secondsRemaining(10_000, 30_000)).toBe(0);
  });
});

describe("stateLabel", () => {
  it("moi IntentState co nhan tieng Viet, khong trung", () => {
    const states = [
      "DRAFT",
      "PENDING_RISK",
      "AWAITING_CONFIRM",
      "SENDING",
      "SENT",
      "FILLED",
      "PARTIALLY_FILLED",
      "REJECTED",
      "EXPIRED",
      "CANCELLED_BY_USER",
      "UNKNOWN",
      "CLOSED",
      "PARTIALLY_CLOSED",
    ] as const;
    const labels = states.map((s) => stateLabel(s));
    expect(labels).toHaveLength(13);
    expect(new Set(labels).size).toBe(13);
    expect(stateLabel("AWAITING_CONFIRM")).toBe("Chờ xác nhận");
    expect(stateLabel("FILLED")).toBe("Đã khớp");
    expect(stateLabel("REJECTED")).toBe("Bị từ chối");
  });

  it("EN: moi IntentState co nhan tieng Anh, khong trung", () => {
    const states = [
      "DRAFT",
      "PENDING_RISK",
      "AWAITING_CONFIRM",
      "SENDING",
      "SENT",
      "FILLED",
      "PARTIALLY_FILLED",
      "REJECTED",
      "EXPIRED",
      "CANCELLED_BY_USER",
      "UNKNOWN",
      "CLOSED",
      "PARTIALLY_CLOSED",
    ] as const;
    const labels = states.map((s) => stateLabel(s, "en"));
    expect(labels).toHaveLength(13);
    expect(new Set(labels).size).toBe(13);
    expect(stateLabel("AWAITING_CONFIRM", "en")).toBe("Awaiting confirmation");
    expect(stateLabel("FILLED", "en")).toBe("Filled");
    expect(stateLabel("REJECTED", "en")).toBe("Rejected");
  });
});

describe("sideLabel", () => {
  it("BUY -> MUA, SELL -> BÁN", () => {
    expect(sideLabel("BUY")).toBe("MUA");
    expect(sideLabel("SELL")).toBe("BÁN");
  });

  it("EN: BUY -> BUY, SELL -> SELL", () => {
    expect(sideLabel("BUY", "en")).toBe("BUY");
    expect(sideLabel("SELL", "en")).toBe("SELL");
  });
});

describe("journalTradesToCsv", () => {
  it("header LUON co cot is_paper; danh sach rong chi co header", () => {
    const csv = journalTradesToCsv([]);
    const lines = csv.split("\n");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("is_paper");
    expect(lines[0]).toContain("is_admin_test");
  });

  it("Paper -> is_paper=1, Live -> is_paper=0, khong tron", () => {
    const csv = journalTradesToCsv([
      makeTrade({ id: "t-paper" }),
      makeTrade({ id: "t-live", isPaper: false, pnl: -50, pnlR: -1 }),
    ]);
    const lines = csv.split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("t-paper");
    expect(lines[1]?.split(",")[15]).toBe("1");
    expect(lines[2]).toContain("t-live");
    expect(lines[2]?.split(",")[15]).toBe("0");
    expect(lines[2]).toContain("-50");
  });

  it("V11-3b (D-37): cot note CUOI CUNG (index 18); lenh demo ghi DEMO, lenh live de trong", () => {
    const csv = journalTradesToCsv([
      makeTrade({ id: "t-demo", note: "DEMO" }),
      makeTrade({ id: "t-live", note: null }),
    ]);
    const lines = csv.split("\n");
    expect(lines[0]).toContain("note");
    expect(lines[0]?.split(",")[18]).toBe("note");
    // Cot cu (is_paper index 15) khong doi.
    expect(lines[1]?.split(",")[15]).toBe("1");
    expect(lines[1]?.split(",")[18]).toBe("DEMO");
    expect(lines[2]?.split(",")[18]).toBe("");
  });
});
