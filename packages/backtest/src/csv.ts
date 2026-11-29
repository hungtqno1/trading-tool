import type { BacktestResult } from "./runner.js";

/**
 * Xuat CSV — FR-18 (thuan, chay Node + browser).
 *
 * Dinh dang (xem ADR-0018):
 * - Khoi tom tat: 2 cot `metric,value` (rule, total_trades, win_rate,
 *   profit_factor, max_drawdown, pre_count, confirmed_count,
 *   cancelled_count, note). So giu nguyen do chinh xac day du (String(n))
 *   de doc lai khop ket qua; profit_factor = Infinity khi co lai ma
 *   khong co trade lo nao.
 * - 1 dong trong, roi bang trade: entry_ts,exit_ts,entry_price,
 *   exit_price,pnl,side,exit_reason,stop_loss,take_profit (ts = epoch ms).
 * - Dong `note` mang disclaimer bat buoc "Khong phai khuyen nghi dau tu."
 */

function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function num(value: number | undefined): string {
  return value === undefined ? "" : String(value);
}

export function toCSV(result: BacktestResult, ruleName = ""): string {
  const lines: string[] = [
    "metric,value",
    `rule,${csvEscape(ruleName)}`,
    `total_trades,${result.totalTrades}`,
    `win_rate,${result.winRate}`,
    `profit_factor,${result.profitFactor}`,
    `max_drawdown,${result.maxDrawdown}`,
    `pre_count,${result.preCount}`,
    `confirmed_count,${result.confirmedCount}`,
    `cancelled_count,${result.cancelledCount}`,
    "note,Không phải khuyến nghị đầu tư.",
    "",
    "entry_ts,exit_ts,entry_price,exit_price,pnl,side,exit_reason,stop_loss,take_profit",
  ];
  for (const t of result.trades) {
    lines.push(
      [
        String(t.entryTs),
        String(t.exitTs),
        num(t.entryPrice),
        num(t.exitPrice),
        num(t.pnl),
        t.side ?? "",
        t.exitReason ?? "",
        num(t.stopLoss),
        num(t.takeProfit),
      ].join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}
