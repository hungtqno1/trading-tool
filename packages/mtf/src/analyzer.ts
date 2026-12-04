import type { Regime } from "@goldpulse/regime";
import type { MtfRow } from "./matrix.js";

/**
 * MTF analyzer — V11-4b §3.2 (v1.2 §6), ham thuan.
 *
 * F1/F2 (chieu BUY): regime khung tuong ung la UPTREND -> 1;
 * RANGE -> 0,25; nguoc chieu (DOWNTREND) -> 0;
 * HIGH_VOLATILITY/UNCERTAIN -> 0 (khong thuan, khong phai RANGE).
 * Chieu SELL doi xung (DOWNTREND -> 1).
 *
 * Xung dot (§3.2): regime khung thiet lap HOAC khung xu huong
 * nguoc chieu voi phia dang xet -> F tuong ung = 0 VA quyet dinh
 * la WAIT voi ma MTF_CONFLICT khi blockOnConflict = true (mac
 * dinh). Tat blockOnConflict -> chi tru diem (F = 0), khong chan.
 * HIGH_VOLATILITY/UNCERTAIN chi cho F = 0, KHONG phai xung dot.
 */

export type DecisionSide = "BUY" | "SELL";

/** Diem F1/F2 (0, 0,25 hoac 1) cho 1 regime khung lon theo phia dang xet. */
export function mtfFactor(regime: Regime | null, side: DecisionSide): number {
  if (regime === null) return 0;
  if (side === "BUY") {
    if (regime === "UPTREND") return 1;
    if (regime === "RANGE") return 0.25;
    return 0;
  }
  if (regime === "DOWNTREND") return 1;
  if (regime === "RANGE") return 0.25;
  return 0;
}

/** true khi regime khung lon nguoc chieu voi phia dang xet (xung dot MTF). */
export function isOppositeRegime(regime: Regime | null, side: DecisionSide): boolean {
  if (regime === null) return false;
  return side === "BUY" ? regime === "DOWNTREND" : regime === "UPTREND";
}

/**
 * Diem nhom MTF (0-1) cho 1 phia + co xung dot hay khong.
 * - H4 (chi F1): diem nhom = F1 (trong so con 1,0).
 * - Khac: diem nhom = 0,5 x F1 + 0,5 x F2.
 * - Xung dot = setup HOAC trend nguoc chieu phia dang xet.
 */
export function analyzeMtf(
  row: MtfRow,
  setupRegime: Regime | null,
  trendRegime: Regime | null,
  side: DecisionSide,
): { score: number; conflict: boolean } {
  if (row.noMtf) return { score: 0, conflict: false };
  const f1 = mtfFactor(setupRegime, side);
  const f2 = row.trendTfMinutes === null ? 0 : mtfFactor(trendRegime, side);
  const score = row.setupWeight * f1 + row.trendWeight * f2;
  const conflict = isOppositeRegime(setupRegime, side) || isOppositeRegime(trendRegime, side);
  return { score, conflict };
}
