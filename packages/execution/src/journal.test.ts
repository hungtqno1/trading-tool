import { describe, expect, it } from "vitest";
import { computeJournalStats, filterTrades } from "./journal.js";
import type { JournalTrade } from "./types.js";

function trade(overrides: Partial<JournalTrade> = {}): JournalTrade {
  return {
    id: "jt-1",
    clientOrderId: "gp-1-1",
    ticket: "paper-t1",
    symbol: "XAUUSD",
    side: "BUY",
    entryTs: 1000,
    exitTs: 2000,
    entryPrice: 3650,
    exitPrice: 3651,
    volume: 0.2,
    pnl: 20,
    pnlR: 0.2,
    fees: 0,
    sl: 3645,
    tp: 3660,
    isPaper: true,
    isAdminTest: false,
    isExternal: false,
    ruleId: "r1",
    note: null,
    createdAt: 2000,
    ...overrides,
  };
}

describe("computeJournalStats", () => {
  it("rong: count 0, winRate/PF/avg null, tong 0", () => {
    expect(computeJournalStats([])).toEqual({
      count: 0,
      wins: 0,
      losses: 0,
      winRate: null,
      profitFactor: null,
      totalPnl: 0,
      totalPnlR: 0,
      avgWin: null,
      avgLoss: null,
    });
  });

  it("toan thang: winRate 1, PF Infinity, avgLoss null", () => {
    const stats = computeJournalStats([
      trade({ id: "jt-1", pnl: 20, pnlR: 0.2 }),
      trade({ id: "jt-2", pnl: 30, pnlR: 0.3 }),
    ]);
    expect(stats).toMatchObject({
      count: 2,
      wins: 2,
      losses: 0,
      winRate: 1,
      profitFactor: Number.POSITIVE_INFINITY,
      totalPnl: 50,
      totalPnlR: 0.5,
      avgWin: 25,
      avgLoss: null,
    });
  });

  it("thang/thua/hoa: hoa khong tinh win/loss; PF = grossWin/grossLoss", () => {
    const stats = computeJournalStats([
      trade({ id: "jt-1", pnl: 20, pnlR: 0.2 }),
      trade({ id: "jt-2", pnl: -10, pnlR: -0.1 }),
      trade({ id: "jt-3", pnl: 0, pnlR: 0 }),
      trade({ id: "jt-4", pnl: null, pnlR: null }),
    ]);
    expect(stats.count).toBe(4);
    expect(stats.wins).toBe(1);
    expect(stats.losses).toBe(1);
    // winRate = wins / so giao dich CO pnl (3) = 1/3
    expect(stats.winRate).toBeCloseTo(1 / 3, 10);
    expect(stats.profitFactor).toBeCloseTo(2, 10);
    expect(stats.totalPnl).toBe(10);
    expect(stats.totalPnlR).toBeCloseTo(0.1, 10);
    expect(stats.avgWin).toBe(20);
    expect(stats.avgLoss).toBe(10);
  });

  it("toan thua: winRate 0, PF 0, avgWin null", () => {
    const stats = computeJournalStats([trade({ id: "jt-1", pnl: -10, pnlR: -0.1 })]);
    expect(stats).toMatchObject({
      wins: 0,
      losses: 1,
      winRate: 0,
      profitFactor: 0,
      avgWin: null,
      avgLoss: 10,
    });
  });

  it("chi co giao dich hoa (pnl 0): PF null, winRate 0", () => {
    const stats = computeJournalStats([trade({ id: "jt-1", pnl: 0, pnlR: 0 })]);
    expect(stats.winRate).toBe(0);
    expect(stats.profitFactor).toBeNull();
  });
});

describe("filterTrades", () => {
  it("loc rieng Paper / Live theo isPaper, khong tron", () => {
    const trades = [
      trade({ id: "jt-1", isPaper: true }),
      trade({ id: "jt-2", isPaper: false }),
      trade({ id: "jt-3", isPaper: true }),
    ];
    expect(filterTrades(trades, "PAPER").map((t) => t.id)).toEqual(["jt-1", "jt-3"]);
    expect(filterTrades(trades, "LIVE").map((t) => t.id)).toEqual(["jt-2"]);
    // Thong ke rieng: PnL Paper khong cong vao Live
    expect(computeJournalStats(filterTrades(trades, "LIVE")).count).toBe(1);
  });
});
