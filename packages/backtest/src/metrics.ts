/**
 * Metrics K1 — V11-5 §4.1 + §4.2.
 *
 * Tat ca chi so tien tinh tren PnL tien net-of-cost (§1 PR1). Khi
 * `size = null` (SPEC_MISSING) thi chi so tien = null + chu thich,
 * chi so theo gia van tinh (don vi luc do la gia, ghi ro o `unit`).
 *
 * - profitFactor giu hanh vi ham cu (runner.ts): 0 khi khong co lenh,
 *   Infinity khi khong co lenh thua va co lai (bang §4.1 ghi "null
 *   khi khong co lenh" — khong ap dung, giu hanh vi cu theo cot
 *   "Ghi chu" cua bang; ghi ADR-0053).
 * - maxDrawdown giu hanh vi ham cu, doi don vi gia -> tien khi co
 *   PnL tien (duong von cong don theo gia dong lenh).
 * - Trades phai theo thu tu dong lenh (exitTs tang dan); ham tu sap
 *   lai theo exitTs (stable) de chac chan.
 */

export interface K1TradeInput {
  entryTs: number;
  exitTs: number;
  /** PnL theo don vi gia (v1.0: 1 don vi khoi luong) — luon co. */
  pnl: number;
  /** PnL tien net-of-cost; null khi khong co size (SPEC_MISSING). */
  pnlMoney: number | null;
  /** PnL theo R (pnlMoney / riskAmount); null khi khong co riskAmount. */
  pnlR: number | null;
  /** Len h mo ho (TC-22): khong biet SL hay TP cham truoc. */
  ambiguous: boolean;
}

export interface K1Metrics {
  totalTrades: number;
  /** totalPnlMoney / equity0; null khi khong co PnL tien. */
  netReturn: number | null;
  /** USD/lenh; null khi khong co PnL tien. */
  expectancy: number | null;
  /** R/lenh; null khi khong co PnL R. */
  expectancyR: number | null;
  /** grossWin / grossLoss; 0 khi khong co lenh; Infinity khi chi thang. */
  profitFactor: number;
  /** Drawdown toi da cua duong von (don vi theo `unit`). */
  maxDrawdown: number;
  /** totalPnlR / so lenh co pnlR; null khi khong co PnL R. */
  averageR: number | null;
  maxConsecutiveLosses: number;
  currentConsecutiveLosses: number;
  winRate: number;
  grossWin: number;
  grossLoss: number;
  avgWin: number;
  avgLoss: number;
  ambiguousCount: number;
  /** Von sau moi lenh (equity0 + PnL cong don, don vi theo `unit`). */
  equityCurve: number[];
  /** Tong PnL tien; null khi khong co PnL tien. */
  totalPnlMoney: number | null;
  /** Tong PnL R; null khi khong co PnL R. */
  totalPnlR: number | null;
  /** Tong PnL theo don vi tinh (`unit`): tien neu co, khong thi gia. */
  totalPnl: number;
  /** Don vi cua grossWin/grossLoss/maxDrawdown/equityCurve/totalPnl. */
  unit: "money" | "price";
  /** Giai thich khi chi so tien = null (SPEC_MISSING); null neu co du. */
  moneyNote: string | null;
}

export interface ComputeK1Options {
  /** Von dau ky (paper mac dinh 10.000 USD — §3.2). */
  equity0?: number;
}

export const DEFAULT_EQUITY0 = 10_000;

/** Chu thich khi chi so tien khong tinh duoc vi thieu size (SPEC_MISSING). */
export const MONEY_MISSING_NOTE =
  "Một số lệnh chưa có PnL tiền (SPEC_MISSING — chưa có thông số hợp đồng đã xác nhận) nên các chỉ số tiền hiển thị “—”.";

export function computeK1Metrics(
  trades: readonly K1TradeInput[],
  opts: ComputeK1Options = {},
): K1Metrics {
  const equity0 = opts.equity0 ?? DEFAULT_EQUITY0;
  if (!Number.isFinite(equity0) || equity0 <= 0) {
    throw new RangeError(`[metrics] equity0 phai > 0 (nhan duoc ${equity0})`);
  }
  // Sap theo exitTs (stable) — duong von + chuoi thua phu thuoc thu tu dong lenh.
  const ordered = [...trades].sort((a, b) => a.exitTs - b.exitTs);
  const n = ordered.length;
  const moneyAvailable = n > 0 && ordered.every((t) => t.pnlMoney !== null);
  const rAvailable = n > 0 && ordered.every((t) => t.pnlR !== null);
  const unit: "money" | "price" = moneyAvailable ? "money" : "price";
  // Gia tri tinh toan moi lenh (tien neu co, khong thi gia).
  const values = ordered.map((t) => (moneyAvailable ? (t.pnlMoney as number) : t.pnl));
  let wins = 0;
  let losses = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let totalPnl = 0;
  let equity = equity0;
  let peak = equity0;
  let maxDrawdown = 0;
  const equityCurve: number[] = [];
  let maxStreak = 0;
  let curStreak = 0;
  let ambiguousCount = 0;
  for (let i = 0; i < n; i++) {
    const v = values[i]!;
    if (v > 0) {
      wins += 1;
      grossWin += v;
      curStreak = 0;
    } else if (v < 0) {
      losses += 1;
      grossLoss += -v;
      curStreak += 1;
      if (curStreak > maxStreak) maxStreak = curStreak;
    } else {
      // Hoa von: khong phai lenh thua, cat chuoi thua.
      curStreak = 0;
    }
    if (ordered[i]!.ambiguous) ambiguousCount += 1;
    totalPnl += v;
    equity += v;
    equityCurve.push(equity);
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDrawdown) maxDrawdown = dd;
  }
  const totalPnlMoney = moneyAvailable
    ? ordered.reduce((s, t) => s + (t.pnlMoney as number), 0)
    : null;
  const totalPnlR = rAvailable ? ordered.reduce((s, t) => s + (t.pnlR as number), 0) : null;
  const profitFactor =
    grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Number.POSITIVE_INFINITY : 0;
  return {
    totalTrades: n,
    netReturn: moneyAvailable && totalPnlMoney !== null ? totalPnlMoney / equity0 : null,
    expectancy: moneyAvailable && totalPnlMoney !== null && n > 0 ? totalPnlMoney / n : null,
    expectancyR: rAvailable && totalPnlR !== null && n > 0 ? totalPnlR / n : null,
    profitFactor,
    maxDrawdown,
    averageR: rAvailable && totalPnlR !== null && n > 0 ? totalPnlR / n : null,
    maxConsecutiveLosses: maxStreak,
    currentConsecutiveLosses: curStreak,
    winRate: n > 0 ? wins / n : 0,
    grossWin,
    grossLoss,
    avgWin: wins > 0 ? grossWin / wins : 0,
    avgLoss: losses > 0 ? grossLoss / losses : 0,
    ambiguousCount,
    equityCurve,
    totalPnlMoney,
    totalPnlR,
    totalPnl,
    unit,
    moneyNote: moneyAvailable || n === 0 ? null : MONEY_MISSING_NOTE,
  };
}
