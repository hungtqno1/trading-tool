import { DEFAULT_SL_ATR, DEFAULT_TP_ATR } from "./sltp.js";
import { DEFAULT_COOLDOWN_BARS, DEFAULT_LEAD_TIME_SEC, DEFAULT_STABILITY_SEC } from "./types.js";
import type { AlertRule } from "./types.js";

/**
 * Nguong ADX mac dinh cua preset "Xu huong + Dong luong" (B39: truoc day
 * ghi cung 20 trong code, khong cho doi). ADX > nguong = xu huong du manh.
 */
export const DEFAULT_ADX_THRESHOLD = 20;

/**
 * ADX theo dinh nghia chay 0–100; nguong > 100 tao quy tac khong bao
 * gio bao (R5 ra B39, 2026-12-02). Dialog chan > 100, tang pure kep
 * toi da 100 de khong caller nao dung duoc quy tac "chet".
 */
export const MAX_ADX_THRESHOLD = 100;

/** Nguong ADX hop le de luu: so huu han tu 1 den 100. */
export function isValidAdxThreshold(value: number): boolean {
  return Number.isFinite(value) && value > 0 && value <= MAX_ADX_THRESHOLD;
}

/**
 * Chuan hoa nguong ADX do nguoi dung nhap: so huu han > 0 giu nguyen
 * nhung kep toi da 100; con lai (undefined/NaN/0/am/vo cuc) thi ve
 * mac dinh 20.
 */
export function normalizeAdxThreshold(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) && value > 0
    ? Math.min(value, MAX_ADX_THRESHOLD)
    : DEFAULT_ADX_THRESHOLD;
}

/**
 * Preset "Xu huong + Dong luong" (tai lieu muc 8, JSON cau hinh mau).
 *
 * Key output DA KIEM CHUNG trong registry/defs (packages/indicators/src):
 * - "ema-cloud.fast" / "ema-cloud.slow" — defId that la "ema-cloud"
 *   (tai lieu viet "emaCloud.fast"; dung key that, xem docs/gd4-rule-spec.md).
 * - "supertrend.dir" (1 = tang, -1 = giam), "rsi.value" / "rsi.ma",
 *   "adx.adx" — khop mau tai lieu.
 *
 * Leech so voi JSON mau trong tai lieu: bo `proximity.zone: "orderBlock.buy"`
 * vi order-block that khong co output "buy" (chi buyTop/buyBottom/
 * sellTop/sellBottom) — them vao se la ref chet, resolveOperand luon null.
 *
 * B39: `adxThreshold` (mac dinh 20) cho phep dialog "Tao canh bao" cho
 * nguoi dung doi nguong ADX luc tao rule; khong truyen thi hanh vi cu
 * giu nguyen (ADX > 20).
 */
export function createTrendMomentumRules(
  symbol: string,
  timeframe: string,
  adxThreshold: number = DEFAULT_ADX_THRESHOLD,
): AlertRule[] {
  const adx = normalizeAdxThreshold(adxThreshold);
  const base = {
    symbol,
    timeframe,
    logic: "AND" as const,
    leadTimeSec: DEFAULT_LEAD_TIME_SEC,
    stabilitySec: DEFAULT_STABILITY_SEC,
    // V11-4a: preset tao rule day du — preMode window + minReactionSec 10
    // (mac dinh cua validateRule) de file preset xuat ra ghi ro, round-trip
    // serialize/parse giong het (khong bi validateRule dien them sau).
    preMode: "window" as const,
    minReactionSec: 10,
    channels: ["popup", "sound", "toast", "telegram"] as const,
    cooldownBars: DEFAULT_COOLDOWN_BARS,
    // He so SL/TP dung chung tu sltp.ts (FR-17): SL 1,5xATR / TP 3xATR.
    riskHint: { slAtr: DEFAULT_SL_ATR, tpAtr: DEFAULT_TP_ATR },
  };
  const buy: AlertRule = {
    ...base,
    channels: [...base.channels],
    id: `${symbol}-${timeframe}-trend-momentum-buy`,
    // V11-4a (D-51): ten preset dung tu huong "Tăng"/"Giảm" — MUA/BÁN
    // chi dung cho "Thiet lap MUA/BAN dat chuan" (V11-4b).
    name: `Xu hướng + Động lượng — Tăng — ${symbol} ${timeframe}`,
    enabled: true,
    side: "BUY",
    conditions: [
      { left: "ema-cloud.fast", op: ">", right: "ema-cloud.slow" },
      { left: "supertrend.dir", op: "==", right: 1 },
      { left: "rsi.value", op: "crossAbove", right: "rsi.ma" },
      { left: "adx.adx", op: ">", right: adx },
    ],
  };
  const sell: AlertRule = {
    ...base,
    channels: [...base.channels],
    id: `${symbol}-${timeframe}-trend-momentum-sell`,
    // V11-4a (D-51): xem ghi chu o rule BUY.
    name: `Xu hướng + Động lượng — Giảm — ${symbol} ${timeframe}`,
    enabled: true,
    side: "SELL",
    conditions: [
      { left: "ema-cloud.fast", op: "<", right: "ema-cloud.slow" },
      { left: "supertrend.dir", op: "==", right: -1 },
      { left: "rsi.value", op: "crossBelow", right: "rsi.ma" },
      { left: "adx.adx", op: ">", right: adx },
    ],
  };
  return [buy, sell];
}

/**
 * Canh bao gia FR-12: mot dieu kien duy nhat tren gia hien tai.
 * direction "above": price >= price; "below": price <= price.
 */
export function createPriceRule(
  symbol: string,
  timeframe: string,
  price: number,
  direction: "above" | "below",
): AlertRule {
  return {
    id: `${symbol}-${timeframe}-price-${direction}-${price}`,
    name: `Cảnh báo giá ${symbol} @ ${price}`,
    enabled: true,
    symbol,
    timeframe,
    side: direction === "above" ? "BUY" : "SELL",
    leadTimeSec: DEFAULT_LEAD_TIME_SEC,
    stabilitySec: DEFAULT_STABILITY_SEC,
    // V11-4a: xem ghi chu preMode/minReactionSec o createTrendMomentumRules.
    preMode: "window" as const,
    minReactionSec: 10,
    logic: "AND",
    conditions: [
      direction === "above"
        ? { left: "price", op: ">=", right: price }
        : { left: "price", op: "<=", right: price },
    ],
    channels: ["popup", "sound", "toast"],
    cooldownBars: DEFAULT_COOLDOWN_BARS,
  };
}
