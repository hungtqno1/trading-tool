import type { AlertRule } from "@goldpulse/alerts";

export interface BacktestConfig {
  rule: AlertRule;
  from: number; // epoch ms
  to: number; // epoch ms
}

export interface BacktestTrade {
  entryTs: number;
  exitTs: number;
  entryPrice: number;
  exitPrice: number;
  pnl: number;
}

export interface BacktestResult {
  trades: BacktestTrade[];
  totalTrades: number;
  winRate: number; // 0..1
  profitFactor: number;
  maxDrawdown: number;
}

export function emptyResult(): BacktestResult {
  return { trades: [], totalTrades: 0, winRate: 0, profitFactor: 0, maxDrawdown: 0 };
}

export interface BacktestRunner {
  run(config: BacktestConfig): Promise<BacktestResult>;
}

/**
 * Stub Giai doan 0 — FR-18 / Giai doan 5 moi implement day du.
 * Ket qua backtest phai khop tinh tay tren 1 bo mau nho (tieu chi GĐ5).
 */
export class BacktestRunnerStub implements BacktestRunner {
  async run(_config: BacktestConfig): Promise<BacktestResult> {
    throw new Error("[backtest] not implemented in Phase 0 — Giai doan 5 moi implement");
  }
}
