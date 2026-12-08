/**
 * Phat hien cham muc Trade Plan — TPO §3 (D-TPO-02, D-TPO-03).
 *
 * Ham thuan, deterministic: cung input -> cung output (khong
 * Date.now, khong doc store — test duoc trong Node nhu
 * ScoreCalculator). CHI goi tren nen DA DONG cua khung vao lenh,
 * trong duong commit khi nen dong cua decision-service — khong goi
 * tren nen dang chay, khong goi tren tick.
 *
 * Quy tac cham (BUY; SELL doi xung):
 * - TP1 cham khi high >= tp1; TP2 khi high >= tp2; TP3 khi high >=
 *   tp3 (neu tp3 != null); SL cham khi low <= sl. Rau nen tinh la
 *   cham (lenh dung that da khop trong nen) — va van khong repaint
 *   vi OHLC da chot luc dong nen.
 * - Mot nen co the cham nhieu muc TP cung luc (nen dai) -> ghi du
 *   cac su kien TP da cham, theo thu tu TP1 -> TP2 -> TP3, cung
 *   hitCandleTs.
 * - Xung dot SL-TP trong cung mot nen (D-TPO-03): nen cham ca SL va
 *   bat ky TP nao -> chi ghi su kien SL voi ambiguous = true, khong
 *   ghi su kien TP cua nen do (SL-first, khop TC-22 cua backtest).
 * - hitPrice = high (doi voi TP) / low (doi voi SL) cua nen cham —
 *   dung de hien thi + doi chieu, khong dung de tinh P&L (overlay
 *   khong mo phong khop lenh).
 */

export type PlanHitLevel = "TP1" | "TP2" | "TP3" | "SL";

export interface PlanHit {
  level: PlanHitLevel;
  hitCandleTs: number;
  hitPrice: number;
  ambiguous: boolean;
}

/** Ke hoach toi thieu detector can (chi cac muc gia + phia). */
export interface PlanHitPlan {
  side: "BUY" | "SELL";
  sl: number;
  tp1: number;
  tp2: number;
  /** null voi ke hoach cu truoc TPO (khong co TP3 — khong bao gio cham TP3). */
  tp3: number | null;
}

/** Nen da dong (chi OHLC can thiet — ts la moc mo nen, ms). */
export interface PlanHitCandle {
  ts: number;
  high: number;
  low: number;
}

/**
 * Phat hien cac muc ke hoach cham tren 1 nen da dong.
 * Tra ve [] khi khong cham muc nao.
 */
export function detectPlanHits(plan: PlanHitPlan, candle: PlanHitCandle): PlanHit[] {
  const isBuy = plan.side === "BUY";
  const tpHit = (tp: number): boolean => (isBuy ? candle.high >= tp : candle.low <= tp);
  const slHit = isBuy ? candle.low <= plan.sl : candle.high >= plan.sl;

  const tpLevels: { level: PlanHitLevel; price: number }[] = [];
  if (tpHit(plan.tp1)) tpLevels.push({ level: "TP1", price: plan.tp1 });
  if (tpHit(plan.tp2)) tpLevels.push({ level: "TP2", price: plan.tp2 });
  if (plan.tp3 !== null && tpHit(plan.tp3)) tpLevels.push({ level: "TP3", price: plan.tp3 });

  // Xung dot SL-TP trong cung mot nen: SL thang, ghi ambiguous = 1
  // (D-TPO-03, khop TC-22) — chi ghi su kien SL, khong ghi TP cua nen do.
  if (slHit && tpLevels.length > 0) {
    return [
      {
        level: "SL",
        hitCandleTs: candle.ts,
        hitPrice: isBuy ? candle.low : candle.high,
        ambiguous: true,
      },
    ];
  }
  if (slHit) {
    return [
      {
        level: "SL",
        hitCandleTs: candle.ts,
        hitPrice: isBuy ? candle.low : candle.high,
        ambiguous: false,
      },
    ];
  }
  const hitPrice = isBuy ? candle.high : candle.low;
  return tpLevels.map(({ level }) => ({
    level,
    hitCandleTs: candle.ts,
    hitPrice,
    ambiguous: false,
  }));
}
