import type { IndicatorDef } from "@goldpulse/core";
import { adxDef } from "./adx.js";
import { aiScoreDef } from "./ai/ai-score.js";
import { aiTrendDef } from "./ai/ai-trend.js";
import { atrDef } from "./atr.js";
import { bollingerDef } from "./bollinger.js";
import { cmfDef } from "./cmf.js";
import { emaCloudDef } from "./ema-cloud.js";
import { emaDef } from "./ema.js";
import { liquidityDef } from "./liquidity.js";
import { macdDef } from "./macd.js";
import { mfiDef } from "./mfi.js";
import { obvDef } from "./obv.js";
import { orderBlockDef } from "./order-block.js";
import { pivotDef } from "./pivot.js";
import { psarDef } from "./psar.js";
import { rsiDef } from "./rsi.js";
import { smaDef } from "./sma.js";
import { stochasticDef } from "./stochastic.js";
import { supertrendDef } from "./supertrend.js";
import { volumeDef } from "./volume.js";
import { vwapDef } from "./vwap.js";

/**
 * Danh sach dinh nghia chi bao, cung thu tu voi INDICATOR_REGISTRY.
 * Danh sach mo: them chi bao moi (vi du chi bao AI sau GD2) chi can
 * them def vao day + metadata vao registry — khong hard-code do dai
 * o bat ky cho nao khac (getDef va cac vong lap lam viec voi do dai tuy y).
 */
export const INDICATOR_DEFS: readonly IndicatorDef<unknown>[] = [
  smaDef,
  emaDef,
  emaCloudDef,
  supertrendDef,
  psarDef,
  vwapDef,
  bollingerDef,
  atrDef,
  rsiDef,
  stochasticDef,
  macdDef,
  adxDef,
  volumeDef,
  obvDef,
  mfiDef,
  cmfDef,
  pivotDef,
  liquidityDef,
  orderBlockDef,
  aiTrendDef,
  aiScoreDef,
];

export function getDef(id: string): IndicatorDef<unknown> | undefined {
  return INDICATOR_DEFS.find((d) => d.id === id);
}
