/**
 * V11-6 §2.3: canh bao theo boi canh — hien ngay duoi quyet dinh, CHI khi
 * dieu kien that xay ra. Ham thuan: dau vao la cac dieu kien da tinh san,
 * dau ra la danh sach canh bao can hien (rong = khong hien gi).
 *
 * CO Y KHONG CO: hang "Gan tin/su kien" — chua co lich tin dang tin cay nao
 * duoc tich hop, nen KHONG gia lap canh bao tin tuc (R5 muc 2). Type nay
 * khong co kind "news" — khong the render hang tin bang ham nay.
 *
 * Cac hang da hien nguyen van o cho khac, KHONG lap lai o day (ADR-0054):
 * khong co tai khoan rui ro (risk.sourceNone), nguon thu cong
 * (risk.sourceManual), thieu thong so hop dong (contract.specMissing),
 * khong co du lieu spread (decision.spreadNotAdded), mau thong so
 * (decision.contractSpecPreset).
 */

export type ContextualWarningKind =
  "spreadHigh" | "atrSpike" | "correlation" | "dailyLoss" | "drawdown";

export interface ContextualWarningInput {
  /**
   * spread / ATR (tu dataQuality.spreadAtrRatio, engine tinh). null = khong
   * co du lieu spread hoac khong co ATR -> khong danh gia duoc -> an.
   */
  spreadAtrRatio: number | null;
  /** regime.entry cua engine; "HIGH_VOLATILITY" = ATR percentile >= 90. */
  regimeEntry: string | null;
  /** So vi the dang mo cung huong (BUY/SELL) — tu execState.positions. */
  sameDirectionOpenPositions: number;
  /** Risk gate da chan vi cham gioi han lo ngay. */
  dailyLossBlocked: boolean;
  /** Gioi han lo ngay (% von) — de hien trong dong canh bao. */
  dailyLossLimitPct: number;
  /** Risk gate da chan vi cham gioi han sut giam (drawdown). */
  drawdownBlocked: boolean;
  /** Gioi han sut giam (% von) — de hien trong dong canh bao. */
  drawdownLimitPct: number;
  /**
   * Thoi diem reset gioi han lo ngay (ky VN 00:00 tiep theo, ms epoch).
   * null chi dung cho drawdown — drawdown khong co thoi diem reset, chi
   * mo lai khi von hoi phuc (lech khoi file R5: R5 gop 1 dong voi
   * "[thoi diem reset]" — khong ap dung cho drawdown; ADR-0054).
   */
  resetAtMs: number | null;
}

export interface ContextualWarning {
  kind: ContextualWarningKind;
  /** spread/ATR khi kind = "spreadHigh". */
  spreadAtrRatio?: number;
  /** So vi the cung huong khi kind = "correlation". */
  openPositions?: number;
  /** Gioi han (% von) khi kind = "dailyLoss" | "drawdown". */
  limitPct?: number;
  /** Thoi diem reset khi kind = "dailyLoss". */
  resetAtMs?: number | null;
}

/**
 * Nguong spread/ATR: spread > ATR x 1 -> bat thuong. Tai dung ngu nghia
 * spreadAtrRatio cua data-quality (spreadAtrRatio > 1 = bat thuong).
 */
export const SPREAD_ATR_RATIO_THRESHOLD = 1;

/** Tu 2 vi the cung huong tro len moi canh bao tuong quan. */
export const CORRELATION_MIN_POSITIONS = 2;

export function selectContextualWarnings(input: ContextualWarningInput): ContextualWarning[] {
  const out: ContextualWarning[] = [];
  if (
    input.spreadAtrRatio !== null &&
    Number.isFinite(input.spreadAtrRatio) &&
    input.spreadAtrRatio > SPREAD_ATR_RATIO_THRESHOLD
  ) {
    out.push({ kind: "spreadHigh", spreadAtrRatio: input.spreadAtrRatio });
  }
  if (input.regimeEntry === "HIGH_VOLATILITY") {
    out.push({ kind: "atrSpike" });
  }
  if (input.sameDirectionOpenPositions >= CORRELATION_MIN_POSITIONS) {
    out.push({ kind: "correlation", openPositions: input.sameDirectionOpenPositions });
  }
  if (input.dailyLossBlocked) {
    out.push({
      kind: "dailyLoss",
      limitPct: input.dailyLossLimitPct,
      resetAtMs: input.resetAtMs,
    });
  }
  if (input.drawdownBlocked) {
    out.push({ kind: "drawdown", limitPct: input.drawdownLimitPct, resetAtMs: null });
  }
  return out;
}
