/**
 * Risk accounts — V11-4b §6.
 *
 * Ham thuan kiem tra gioi han rui ro cua tai khoan dang chon truoc khi
 * Gate cho phep mot thiet lap moi. KHONG biet license: viec CO
 * CUONG CHE gioi han hay khong (Pro Full) do desktop driver quyet
 * dinh (truyen enforce=false cho Free — xem decision-gate.ts);
 * core chi tinh dung/sai + so lieu.
 *
 * Nguon tai khoan (RiskAccountSource):
 * - "paper": PaperAccount (mac dinh 10.000 USD khi cai moi).
 * - "manual": von tu khai + P&L Journal (khong bao gio trinh bay
 *   gioi han manual nhu "da xac minh" — xem canh bao o ket qua).
 * - "mt5": chi o v2.0 — o v1.x Gate coi nhu "none" + canh bao
 *   "MT5 chưa có ở v1.x" (driver xu ly; ham nay tra sourceEffectif
 *   "none" khi nhan mt5).
 * - "none": gate rui ro TAT (panel hien dong canh bao R5).
 *
 * Gioi han preset nguoi moi (§6.2 + D-2): risk/lenh 0,5% (o RiskPolicy),
 * lo ngay 2%, tong rui ro mo 2%, drawdown 10% tu dinh von,
 * toi da 3 vi the mo.
 *
 * Daily loss: driver truyen dailyLossUsd da tinh bang DailyLossTracker
 * (tai su dung — khong tinh lai o day).
 */

import {
  DEFAULT_MAX_DRAWDOWN_PCT,
  DEFAULT_MAX_TOTAL_OPEN_RISK_PCT,
  type RiskPolicy,
} from "@goldpulse/risk";
import type { RiskAccountSource } from "./types.js";

/** Ma chan cua Gate khi vuot gioi han rui ro (V11-4b §6.4, TC-27/TC-34). */
export type RiskBlockCode =
  "RISK_DAILY_LOSS" | "RISK_OPEN_EXPOSURE" | "RISK_DRAWDOWN" | "RISK_MAX_POSITIONS";

/** Vi the mo dung de tinh tong rui ro mo. */
export interface OpenPositionInput {
  /** Gia vao. */
  entry: number;
  /** Stop Loss; null = chua ghi SL (manual) -> khong tinh vao tong + canh bao. */
  stopLoss: number | null;
  /** Khoi luong (lot). */
  size: number;
  /** Buoc gia (vd. 0,01). */
  tickSize: number;
  /** Gia tri 1 tick / lot (vd. 1 USD). */
  tickValue: number;
}

export interface RiskAccountCheckInput {
  /** Nguon tai khoan dang chon. */
  source: RiskAccountSource;
  /** Von hien tai (equity) cua tai khoan do. */
  equity: number;
  /** Dinh von cao nhat da thay (cap nhat moi lan von thay doi). */
  peakEquity: number;
  /** Lo thuc hien + lo noi trong ngay (USD, >= 0) — tu DailyLossTracker. */
  dailyLossUsd: number;
  /** Von dau ngay (de tinh % lo ngay) — thuong = equity dau ngay. */
  dayStartEquity: number;
  /** Cac vi the dang mo cua nguon nay. */
  openPositions: readonly OpenPositionInput[];
  /** Policy gioi han dang ap dung (paper 0,5% — D-2). */
  policy: RiskPolicy;
}

export interface RiskAccountCheckResult {
  /** Nguon thuc te ap dung ("mt5" o v1.x -> "none"). */
  effectiveSource: RiskAccountSource;
  /** true = bi chan (khong cho thiet lap moi). */
  blocked: boolean;
  /** Ma chan (null khi khong bi chan). */
  code: RiskBlockCode | null;
  /** % tong rui ro mo / equity (0-1). */
  openRiskPct: number;
  /** % drawdown tu dinh von (0-1). */
  drawdownPct: number;
  /** % lo ngay da dung / gioi han ngay (0-1, co the > 1 khi vuot). */
  dailyLossPctUsed: number;
  /** true khi co vi the mo chua ghi SL — tong rui ro co the tinh thieu. */
  hasOpenPositionWithoutSl: boolean;
  /** Canh bao hien thi tren panel (null khi khong co). */
  warning: string | null;
}

/** Canh bao R5 §6.1 (nguyen van thiet ke): chua chon tai khoan rui ro. */
export const RISK_SOURCE_NONE_WARNING =
  "Chưa chọn tài khoản rủi ro — giới hạn lỗ ngày không được áp dụng.";
/** Canh bao R5 §6.3: so lieu manual tu khai, khong phai so lieu xac minh. */
export const RISK_SOURCE_MANUAL_WARNING =
  "Số liệu tự khai — giới hạn chỉ mang tính tham khảo, không phải số liệu đã xác minh.";
/** Canh bao khi nguon luu la mt5 o v1.x (chua co MT5). */
export const RISK_SOURCE_MT5_WARNING = "MT5 chưa có ở v1.x — giới hạn rủi ro không được áp dụng.";

/**
 * Kiem tra gioi han rui ro. Thu tu uu tien: so vi the -> lo ngay ->
 * tong rui ro mo -> drawdown (ma chan dau tien gap se duoc tra ve;
 * Gate chi can 1 ma).
 */
export function checkRiskAccountLimits(input: RiskAccountCheckInput): RiskAccountCheckResult {
  const { source, equity, peakEquity, dailyLossUsd, dayStartEquity, openPositions, policy } = input;
  const effectiveSource: RiskAccountSource = source === "mt5" ? "none" : source;

  const maxTotalOpenRiskPct = policy.maxTotalOpenRiskPct ?? DEFAULT_MAX_TOTAL_OPEN_RISK_PCT;
  const maxDrawdownPct = policy.maxDrawdownPct ?? DEFAULT_MAX_DRAWDOWN_PCT;
  const dailyLossLimitPct = policy.dailyLossLimitPct;

  // Tong rui ro mo = Σ(|entry - SL| / tickSize x tickValue x size) / equity.
  let openRiskUsd = 0;
  let hasOpenPositionWithoutSl = false;
  for (const p of openPositions) {
    if (p.stopLoss === null) {
      hasOpenPositionWithoutSl = true;
      continue;
    }
    if (p.tickSize > 0) {
      openRiskUsd += (Math.abs(p.entry - p.stopLoss) / p.tickSize) * p.tickValue * p.size;
    }
  }
  const openRiskPct = equity > 0 ? openRiskUsd / equity : 0;
  const drawdownPct = peakEquity > 0 ? Math.max(0, (peakEquity - equity) / peakEquity) : 0;
  const dailyLossLimitUsd = dayStartEquity * dailyLossLimitPct;
  const dailyLossPctUsed =
    dailyLossLimitUsd > 0 ? dailyLossUsd / dailyLossLimitUsd : dailyLossUsd > 0 ? Infinity : 0;

  let blocked = false;
  let code: RiskBlockCode | null = null;
  if (effectiveSource !== "none") {
    if (openPositions.length >= policy.maxOpenPositions) {
      blocked = true;
      code = "RISK_MAX_POSITIONS";
    } else if (dailyLossUsd >= dailyLossLimitUsd) {
      blocked = true;
      code = "RISK_DAILY_LOSS";
    } else if (openRiskPct >= maxTotalOpenRiskPct) {
      blocked = true;
      code = "RISK_OPEN_EXPOSURE";
    } else if (drawdownPct >= maxDrawdownPct) {
      blocked = true;
      code = "RISK_DRAWDOWN";
    }
  }

  let warning: string | null = null;
  if (source === "none") {
    warning = RISK_SOURCE_NONE_WARNING;
  } else if (source === "mt5") {
    warning = RISK_SOURCE_MT5_WARNING;
  } else if (source === "manual") {
    warning = RISK_SOURCE_MANUAL_WARNING;
  }
  if (hasOpenPositionWithoutSl) {
    const slWarning = "có vị thế mở chưa ghi SL — tổng rủi ro có thể tính thiếu";
    warning = warning === null ? slWarning : `${warning} ${slWarning}`;
  }

  return {
    effectiveSource,
    blocked,
    code,
    openRiskPct,
    drawdownPct,
    dailyLossPctUsed,
    hasOpenPositionWithoutSl,
    warning,
  };
}
