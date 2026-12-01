/**
 * Journal — thong ke nhat ky GD8 S2 (R3 §5 journal_trades, §6.4).
 *
 * Thong ke LUON tinh rieng Paper / Live — dung filterTrades() truoc khi
 * goi computeJournalStats(), KHONG bao gio tron PnL Paper vao Live.
 */

import type { JournalStats, JournalTrade } from "./types.js";
import type { ExecutionMode } from "./types.js";

/**
 * Thong ke tu danh sach giao dich da dong.
 * - win: pnl > 0; loss: pnl < 0; hoa (pnl = 0) khong tinh win/loss.
 * - count: tong so giao dich dua vao; winRate = wins / so giao dich CO
 *   pnl (null neu khong co giao dich nao co pnl).
 * - profitFactor = grossWin / grossLoss (null neu khong co pnl;
 *   Infinity neu grossLoss = 0 va grossWin > 0; null neu ca hai = 0).
 * - totalPnl: tong pnl (null tinh nhu 0); totalPnlR: tong pnlR (bo null).
 * - avgWin: trung binh pnl lenh thang; avgLoss: trung binh DO LON pnl
 *   lenh thua (so duong); null neu khong co lenh tuong ung.
 */
export function computeJournalStats(trades: JournalTrade[]): JournalStats {
  let wins = 0;
  let losses = 0;
  let pnlCount = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let totalPnl = 0;
  let totalPnlR = 0;

  for (const trade of trades) {
    if (trade.pnl !== null) {
      pnlCount += 1;
      totalPnl += trade.pnl;
      if (trade.pnl > 0) {
        wins += 1;
        grossWin += trade.pnl;
      } else if (trade.pnl < 0) {
        losses += 1;
        grossLoss += -trade.pnl;
      }
    }
    if (trade.pnlR !== null) totalPnlR += trade.pnlR;
  }

  let profitFactor: number | null = null;
  if (pnlCount > 0) {
    if (grossLoss === 0) {
      profitFactor = grossWin > 0 ? Number.POSITIVE_INFINITY : null;
    } else {
      profitFactor = grossWin / grossLoss;
    }
  }

  return {
    count: trades.length,
    wins,
    losses,
    winRate: pnlCount > 0 ? wins / pnlCount : null,
    profitFactor,
    totalPnl,
    totalPnlR,
    avgWin: wins > 0 ? grossWin / wins : null,
    avgLoss: losses > 0 ? grossLoss / losses : null,
  };
}

/**
 * Loc giao dich theo mode (dua tren co isPaper) — dung cho thong ke
 * rieng tung mode. Paper = isPaper true, Live = isPaper false.
 */
export function filterTrades(trades: JournalTrade[], mode: ExecutionMode): JournalTrade[] {
  const wantPaper = mode === "PAPER";
  return trades.filter((trade) => trade.isPaper === wantPaper);
}
