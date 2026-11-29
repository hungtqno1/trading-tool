import { DEFAULT_SL_ATR, DEFAULT_TP_ATR } from "./sltp.js";
import { DEFAULT_COOLDOWN_BARS, DEFAULT_LEAD_TIME_SEC, DEFAULT_STABILITY_SEC } from "./types.js";
import type { AlertRule } from "./types.js";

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
 */
export function createTrendMomentumRules(symbol: string, timeframe: string): AlertRule[] {
  const base = {
    symbol,
    timeframe,
    logic: "AND" as const,
    leadTimeSec: DEFAULT_LEAD_TIME_SEC,
    stabilitySec: DEFAULT_STABILITY_SEC,
    channels: ["popup", "sound", "toast", "telegram"] as const,
    cooldownBars: DEFAULT_COOLDOWN_BARS,
    // He so SL/TP dung chung tu sltp.ts (FR-17): SL 1,5xATR / TP 3xATR.
    riskHint: { slAtr: DEFAULT_SL_ATR, tpAtr: DEFAULT_TP_ATR },
  };
  const buy: AlertRule = {
    ...base,
    channels: [...base.channels],
    id: `${symbol}-${timeframe}-trend-momentum-buy`,
    name: `Xu hướng + Động lượng (MUA) — ${symbol} ${timeframe}`,
    enabled: true,
    side: "BUY",
    conditions: [
      { left: "ema-cloud.fast", op: ">", right: "ema-cloud.slow" },
      { left: "supertrend.dir", op: "==", right: 1 },
      { left: "rsi.value", op: "crossAbove", right: "rsi.ma" },
      { left: "adx.adx", op: ">", right: 20 },
    ],
  };
  const sell: AlertRule = {
    ...base,
    channels: [...base.channels],
    id: `${symbol}-${timeframe}-trend-momentum-sell`,
    name: `Xu hướng + Động lượng (BÁN) — ${symbol} ${timeframe}`,
    enabled: true,
    side: "SELL",
    conditions: [
      { left: "ema-cloud.fast", op: "<", right: "ema-cloud.slow" },
      { left: "supertrend.dir", op: "==", right: -1 },
      { left: "rsi.value", op: "crossBelow", right: "rsi.ma" },
      { left: "adx.adx", op: ">", right: 20 },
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
