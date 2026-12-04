import type { BacktestResult } from "./runner.js";

/**
 * Xuat CSV — FR-18 (thuan, chay Node + browser).
 *
 * Dinh dang (xem ADR-0018):
 * - Khoi tom tat: 2 cot `metric,value` (rule, total_trades, win_rate,
 *   profit_factor, max_drawdown, pre_count, confirmed_count,
 *   cancelled_count, ambiguous_count, unfilled_confirmed_count,
 *   cost_model_version, cost_spread, cost_slippage, cost_fee_per_trade,
 *   note). So giu nguyen do chinh xac day du (String(n)) de doc lai
 *   khop ket qua; profit_factor = Infinity khi co lai ma khong co
 *   trade lo nao. cost_spread = "— (không có dữ liệu spread)" khi
 *   model.spread null (D-21) — khong giau viec chi phi dang la 0 do
 *   thieu du lieu (§1.3).
 * - 1 dong trong, roi bang trade: entry_ts,exit_ts,entry_price,
 *   exit_price,pnl,side,exit_reason,stop_loss,take_profit,ambiguous
 *   (ts = epoch ms; ambiguous = true/false, TC-22).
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
  const cost = result.costModel;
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
    `ambiguous_count,${result.ambiguousCount}`,
    `unfilled_confirmed_count,${result.unfilledCount}`,
    `cost_model_version,${cost.version}`,
    `cost_spread,${cost.spread === null ? "— (không có dữ liệu spread)" : String(cost.spread)}`,
    `cost_slippage,${cost.slippage}`,
    `cost_fee_per_trade,${cost.feePerTrade}`,
    "note,Không phải khuyến nghị đầu tư.",
    "",
    "entry_ts,exit_ts,entry_price,exit_price,pnl,side,exit_reason,stop_loss,take_profit,ambiguous",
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
        String(t.ambiguous),
      ].join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}
