import type { Regime } from "./types.js";

/**
 * Regime detector — V11-4b §2 (v1.2 §5), ham thuan.
 *
 * Phan loai tren NEN DA DONG (khong dung nen dang chay): close =
 * gia dong nen da dong gan nhat, khong phai gia live.
 *
 * Thu tu uu tien (khop truoc lay truoc — TC-37: vua UPTREND vua
 * ATR percentile >= 90 -> HIGH_VOLATILITY):
 * 1. HIGH_VOLATILITY: phan vi ATR14 (100 nen) >= 90, HOAC
 *    spread/ATR > 0,15. Spread null -> chi xet phan vi ATR (D-23).
 * 2. UPTREND: EMA50 > EMA200, close > EMA50, ADX14 >= 25,
 *    +DI > -DI. (Nguong ADX regime la 25, khac T5 la 20.)
 * 3. DOWNTREND: doi xung UPTREND.
 * 4. RANGE: ADX14 < 20 VA phan vi do rong Bollinger (100 nen) <= 50.
 * 5. UNCERTAIN: khong khop truong hop nao.
 *
 * Input null = khong co du lieu -> dieu kien do khong the dat
 * (false), khong bia so. Vi du: thieu EMA/ADX -> khong the la
 * UPTREND/DOWNTREND; thieu phan vi ATR -> HIGH_VOLATILITY chi co
 * the kich bang spread.
 */

export interface RegimeInput {
  /** Gia dong nen da dong gan nhat cua khung dang xet. */
  close: number | null;
  ema50: number | null;
  ema200: number | null;
  adx14: number | null;
  diPlus: number | null;
  diMinus: number | null;
  /** Phan vi ATR14 tren 100 nen (0-100); null khi chua du du lieu. */
  atrPercentile: number | null;
  /** Phan vi do rong Bollinger tren 100 nen (0-100); null khi chua du. */
  bollingerBandwidthPercentile: number | null;
  /** Spread (cung don vi gia voi ATR); null khi khong co du lieu spread. */
  spread: number | null;
  /** ATR14 cua khung dang xet; null khi chua tinh duoc. */
  atr14: number | null;
}

export interface RegimeResult {
  regime: Regime;
  /**
   * Do tin cay 0-100; null khi UNCERTAIN (khong co quy tac nao
   * khop de dinh luong).
   *
   * Thiet ke §2 khong dinh nghia cong thuc confidence — R4 dien
   * cong thuc don gian, don dieu theo do manh cua quy tac khop
   * (ghi ADR-0049): HIGH_VOLATILITY = phan vi ATR neu kich bang
   * ATR, 90 neu kich bang spread; UPTREND/DOWNTREND = ADX x 2
   * (ADX 25 -> 50, ADX 50 -> 100); RANGE = 100 - phan vi do rong
   * Bollinger (cang hep cang chac la range). Chi luu vao snapshot,
   * khong dung de ra quyet dinh.
   */
  confidence: number | null;
}

/** Nguong ADX cho regime xu huong (25 — khac T5 = 20). */
export const REGIME_ADX_TREND_MIN = 25;
/** Nguong ADX cho RANGE (< 20). */
export const REGIME_ADX_RANGE_MAX = 20;
/** Nguong phan vi ATR cho HIGH_VOLATILITY (>= 90). */
export const REGIME_HIGH_VOL_ATR_PERCENTILE = 90;
/** Nguong phan vi do rong Bollinger cho RANGE (<= 50). */
export const REGIME_RANGE_BB_PERCENTILE_MAX = 50;
/** Nguong spread/ATR cho HIGH_VOLATILITY (> 0,15). */
export const REGIME_HIGH_VOL_SPREAD_ATR = 0.15;

export function detectRegime(input: RegimeInput): RegimeResult {
  const { close, ema50, ema200, adx14, diPlus, diMinus } = input;

  // 1. HIGH_VOLATILITY.
  const atrHighVol =
    input.atrPercentile !== null && input.atrPercentile >= REGIME_HIGH_VOL_ATR_PERCENTILE;
  const spreadHighVol =
    input.spread !== null &&
    input.atr14 !== null &&
    input.atr14 > 0 &&
    input.spread / input.atr14 > REGIME_HIGH_VOL_SPREAD_ATR;
  if (atrHighVol || spreadHighVol) {
    return {
      regime: "HIGH_VOLATILITY",
      confidence: atrHighVol
        ? Math.round(input.atrPercentile as number)
        : REGIME_HIGH_VOL_ATR_PERCENTILE,
    };
  }

  // 2. UPTREND.
  if (
    ema50 !== null &&
    ema200 !== null &&
    close !== null &&
    adx14 !== null &&
    diPlus !== null &&
    diMinus !== null &&
    ema50 > ema200 &&
    close > ema50 &&
    adx14 >= REGIME_ADX_TREND_MIN &&
    diPlus > diMinus
  ) {
    return { regime: "UPTREND", confidence: Math.min(100, Math.round(adx14 * 2)) };
  }

  // 3. DOWNTREND.
  if (
    ema50 !== null &&
    ema200 !== null &&
    close !== null &&
    adx14 !== null &&
    diPlus !== null &&
    diMinus !== null &&
    ema50 < ema200 &&
    close < ema50 &&
    adx14 >= REGIME_ADX_TREND_MIN &&
    diMinus > diPlus
  ) {
    return { regime: "DOWNTREND", confidence: Math.min(100, Math.round(adx14 * 2)) };
  }

  // 4. RANGE.
  if (
    adx14 !== null &&
    input.bollingerBandwidthPercentile !== null &&
    adx14 < REGIME_ADX_RANGE_MAX &&
    input.bollingerBandwidthPercentile <= REGIME_RANGE_BB_PERCENTILE_MAX
  ) {
    return {
      regime: "RANGE",
      confidence: Math.round(100 - input.bollingerBandwidthPercentile),
    };
  }

  // 5. UNCERTAIN.
  return { regime: "UNCERTAIN", confidence: null };
}
