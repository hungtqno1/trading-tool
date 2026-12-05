/**
 * V11-6 muc 1: copy man hinh trong / trang thai dac biet (R5, da cap nhat
 * theo v1.2). Ham thuan: chon dong copy theo trang thai that cua panel va
 * Journal Paper — khong tu suy dien thoi luong hay ly do.
 */

export type WaitCopyKind = "noSetupToday" | "longWait";

export interface WaitCopyInput {
  decision: string;
  /** Co diem so nao duoc trinh bay khong (buyScore/sellScore != null). */
  hasScores: boolean;
  /** Nhan ly do dang hien (decision.reasons) — dung khi CHỜ co ly do. */
  reasons: readonly string[];
}

/**
 * Copy khi CHỜ: khong co diem + khong co ly do -> "hom nay chua co thiet
 * lap"; khong co diem + co ly do -> "dang CHỜ vi [ly do]".
 * Tra null khi khong phai truong hop CHỜ-khong-diem (panel hien copy khac).
 * Khong suy dien "Lau" tu thoi gian: khong co du lieu thoi luong CHỜ, nen
 * "Lau" duoc hieu la CHỜ voi ly do chan da biet (ADR-0054).
 */
export function selectWaitCopy(input: WaitCopyInput): WaitCopyKind | null {
  if (input.decision !== "WAIT" || input.hasScores) return null;
  return input.reasons.length === 0 ? "noSetupToday" : "longWait";
}

/** Hinh dang toi thieu cua 1 lenh Journal de tinh streak — tranh phu thuoc
 *  package execution (khong them dependency moi). */
export interface ClosedPaperTradeLike {
  isPaper: boolean;
  /** PnL theo tien (<= 0 = lo; null = chua dong / chua co ket qua). */
  pnl: number | null;
  /** PnL theo R (uu tien neu co). */
  pnlR: number | null;
  /** Da dong chua (exitTs != null). */
  exitTs: number | null;
  /** true = tuan thu Trade Plan, false = sai ke hoach, null = khong ro. */
  followedPlan?: boolean | null;
}

/**
 * Lenh Paper lo moi nhat da dong ma co the noi "dung/sai ke hoach" — chi
 * tinh lenh co followedPlan da biet (true/false). Lenh co followedPlan
 * null (khong ro, vd. lenh tay/lenh cu khong co plan) duoc bo qua: khong
 * biet thi khong duoc noi la dung ke hoach (R5 muc 6).
 * Lo theo R neu co, khong thi theo tien.
 */
export function latestLosingPaperTrade(
  trades: readonly ClosedPaperTradeLike[],
): ClosedPaperTradeLike | null {
  let best: ClosedPaperTradeLike | null = null;
  for (const t of trades) {
    if (!t.isPaper || t.exitTs === null) continue;
    if (t.followedPlan !== true && t.followedPlan !== false) continue;
    const result = t.pnlR ?? t.pnl;
    if (result === null || result >= 0) continue;
    if (best === null || (best.exitTs ?? 0) < t.exitTs) best = t;
  }
  return best;
}

/**
 * Chuoi thua lien tiep cua Paper (tinh tu lenh dong moi nhat tro ve truoc).
 * Chi dem lenh da dong; lenh hoa (pnl = 0) cat chuoi.
 */
export function paperLossStreak(trades: readonly ClosedPaperTradeLike[]): number {
  const closed = trades
    .filter((t) => t.isPaper && t.exitTs !== null)
    .sort((a, b) => (b.exitTs ?? 0) - (a.exitTs ?? 0));
  let streak = 0;
  for (const t of closed) {
    const result = t.pnlR ?? t.pnl;
    if (result === null || result >= 0) break;
    streak += 1;
  }
  return streak;
}
