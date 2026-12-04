/**
 * Store cho risk_accounts + risk_config_log — V11-4b §6 (migration v5).
 *
 * - risk_accounts: 1 dong / nguon (paper/manual/mt5/none): von
 *   (capital_usd) + dinh von (peak_equity_usd). Nguon dang chon luu o
 *   app settings (khong phai o day — bang nay luu so lieu cua tung
 *   nguon). Von mac dinh khi cai moi: paper 10.000 USD.
 * - risk_config_log: ghi lai moi lan doi risk_account_source (D-59:
 *   reset bo dem ngay + re-baseline dinh von) hoac doi gioi han
 *   (riskPct, dailyLoss, ...): ts, kind, old_value, new_value, note.
 *   kind ∈ {"source-change", "limit-change", ...} — chuoi tu do,
 *   driver ghi ro.
 *
 * Khong cot nao chua key/secret/token.
 */

export interface RiskAccountRow {
  /** "paper" | "manual" | "mt5" | "none". */
  source: string;
  /** Von hien tai cua nguon nay (USD). */
  capitalUsd: number;
  /** Dinh von cao nhat da thay (USD). */
  peakEquityUsd: number;
  updatedAt: number;
}

export interface RiskConfigLogRow {
  id: string;
  ts: number;
  kind: string;
  oldValue: string | null;
  newValue: string | null;
  note: string | null;
}

export interface RiskAccountStore {
  getRiskAccount(source: string): RiskAccountRow | null;
  saveRiskAccount(row: RiskAccountRow): void;
  listRiskAccounts(): RiskAccountRow[];
  logRiskConfig(entry: RiskConfigLogRow): void;
  listRiskConfigLog(limit?: number): RiskConfigLogRow[];
}

/** Von mac dinh cua PaperAccount khi cai moi (V11-4b §6.1). */
export const DEFAULT_PAPER_CAPITAL_USD = 10_000;

/** Store in-memory — dung cho test + desktop khi chua mo SQLite. */
export class InMemoryRiskAccountStore implements RiskAccountStore {
  private readonly accounts = new Map<string, RiskAccountRow>();
  private readonly log: RiskConfigLogRow[] = [];

  getRiskAccount(source: string): RiskAccountRow | null {
    return this.accounts.get(source) ?? null;
  }

  saveRiskAccount(row: RiskAccountRow): void {
    this.accounts.set(row.source, row);
  }

  listRiskAccounts(): RiskAccountRow[] {
    return [...this.accounts.values()].sort((a, b) => a.source.localeCompare(b.source));
  }

  logRiskConfig(entry: RiskConfigLogRow): void {
    this.log.push(entry);
  }

  listRiskConfigLog(limit = 100): RiskConfigLogRow[] {
    return [...this.log].sort((a, b) => b.ts - a.ts).slice(0, limit);
  }
}
