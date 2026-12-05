import type { BacktestResult } from "./runner.js";
import type { DecisionBacktestResult } from "./decision-runner.js";

/**
 * Xuat CSV — FR-18 (thuan, chay Node + browser).
 *
 * Dinh dang (xem ADR-0018):
 * - Khoi tom tat: 2 cot `metric,value` (rule, total_trades, win_rate,
 *   profit_factor, max_drawdown, pre_count, confirmed_count,
 *   cancelled_count, ambiguous_count, unfilled_confirmed_count,
 *   cost_model_version, cost_spread, cost_slippage, cost_fee_per_trade,
 *   fill_model_version, data_fingerprint, config_fingerprint,
 *   split_train_pct, split_validation_pct, split_oos_pct,
 *   assumption_1..N, note). So giu nguyen do chinh xac day du
 *   (String(n)) de doc lai khop ket qua; profit_factor = Infinity khi
 *   co lai ma khong co trade lo nao. cost_spread = "— (không có dữ liệu
 *   spread)" khi model.spread null (D-21) — khong giau viec chi phi
 *   dang la 0 do thieu du lieu (§1.3). Hop gia dinh day du (L-01 QC
 *   PR1): assumption_1..N = buildAssumptionLines + ti le chia + fill
 *   model; fingerprint null -> "—".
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
  const split = result.splitRatios;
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
    // Hop gia dinh day du (L-01 QC PR1): fill model + fingerprint +
    // ti le chia 3 doan + dong gia dinh (funding/overnight o trong
    // buildAssumptionLines). Gia tri null -> "—" (khong bia so).
    `fill_model_version,${result.fillModelVersion}`,
    `data_fingerprint,${result.dataFingerprint ?? "—"}`,
    `config_fingerprint,${result.configFingerprint ?? "—"}`,
    `split_train_pct,${split === null ? "—" : String(Math.round(split.train * 100))}`,
    `split_validation_pct,${split === null ? "—" : String(Math.round(split.validation * 100))}`,
    `split_oos_pct,${split === null ? "—" : String(Math.round(split.oos * 100))}`,
    ...result.assumptionLines.map((line, i) => `assumption_${i + 1},${csvEscape(line)}`),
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

/**
 * Xuat CSV cho backtest quyet dinh (§3) — V11-5 buoc 9.
 *
 * Khoi tom tat: strategy_version, total_trades, win_rate,
 * profit_factor, max_drawdown, net_return, expectancy_usd,
 * expectancy_r, pre/confirmed/cancelled/ambiguous/unfilled, cost model,
 * fill_model_version, data_fingerprint, config_fingerprint,
 * split_train/validation/oos_pct, assumption_1..N, note (disclaimer).
 * Bang trade: entry_ts,exit_ts,entry_price,exit_price,pnl,pnl_money,
 * pnl_r,side,exit_reason,stop_loss,take_profit,size,decision_id,ambiguous.
 * So tien null (SPEC_MISSING) -> "" (khong bia so).
 */
export function toDecisionCSV(result: DecisionBacktestResult, label = ""): string {
  const cost = result.costModel;
  const m = result.metrics;
  const split = result.splitRatios;
  const lines: string[] = [
    "metric,value",
    `label,${csvEscape(label)}`,
    `strategy_version,${result.strategyVersion}`,
    `total_trades,${m.totalTrades}`,
    `win_rate,${m.winRate}`,
    `profit_factor,${m.profitFactor}`,
    `max_drawdown,${m.maxDrawdown}`,
    `net_return,${m.netReturn === null ? "—" : String(m.netReturn)}`,
    `expectancy_usd,${m.expectancy === null ? "—" : String(m.expectancy)}`,
    `expectancy_r,${m.expectancyR === null ? "—" : String(m.expectancyR)}`,
    `pre_count,${result.preCount}`,
    `confirmed_count,${result.confirmedCount}`,
    `cancelled_count,${result.cancelledCount}`,
    `ambiguous_count,${result.ambiguousCount}`,
    `unfilled_confirmed_count,${result.unfilledCount}`,
    `cost_model_version,${cost.version}`,
    `cost_spread,${cost.spread === null ? "— (không có dữ liệu spread)" : String(cost.spread)}`,
    `cost_slippage,${cost.slippage}`,
    `cost_fee_per_trade,${cost.feePerTrade}`,
    `fill_model_version,${result.fillModelVersion}`,
    `data_fingerprint,${result.dataFingerprint}`,
    `config_fingerprint,${result.configFingerprint}`,
    `split_train_pct,${Math.round(split.train * 100)}`,
    `split_validation_pct,${Math.round(split.validation * 100)}`,
    `split_oos_pct,${Math.round(split.oos * 100)}`,
    ...result.assumptionLines.map((line, i) => `assumption_${i + 1},${csvEscape(line)}`),
    "note,Không phải khuyến nghị đầu tư.",
    "",
    "entry_ts,exit_ts,entry_price,exit_price,pnl,pnl_money,pnl_r,side,exit_reason,stop_loss,take_profit,size,decision_id,ambiguous",
  ];
  for (const t of result.trades) {
    lines.push(
      [
        String(t.entryTs),
        String(t.exitTs),
        num(t.entryPrice),
        num(t.exitPrice),
        num(t.pnl),
        t.pnlMoney === null ? "" : String(t.pnlMoney),
        t.pnlR === null ? "" : String(t.pnlR),
        t.side ?? "",
        t.exitReason ?? "",
        num(t.stopLoss),
        num(t.takeProfit),
        t.size === null ? "" : String(t.size),
        t.decisionId ?? "",
        String(t.ambiguous),
      ].join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}
