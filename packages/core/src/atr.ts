import type { Candle } from "./types.js";

/**
 * ATR (Wilder) thuan — V11-1b §8 (dung cho log lech gia dong HTF).
 *
 * Ngu nghia KHOP voi indicators/atr.ts (khong import goi do vi
 * core khong duoc phu thuoc indicators — tranh vong phu thuoc):
 * TR = max(h-l, |h-prevClose|, |l-prevClose|); seed = trung binh
 * N TR dau (nen 2..N+1); sau do lam muot Wilder
 * ATR = (ATR_prev * (N-1) + TR) / N.
 *
 * Tra ve ATR tai nen cuoi cung, hoac null khi chua du N+1 nen
 * (chua co gia tri ATR nao).
 */
export function computeAtr(candles: readonly Candle[], period: number = 14): number | null {
  if (!Number.isInteger(period) || period < 1) {
    throw new Error(`ATR: period phai la so nguyen >= 1 (nhan duoc ${period})`);
  }
  if (candles.length < period + 1) return null;
  let prevClose: number | null = null;
  let trSum = 0;
  let atr: number | null = null;
  let count = 0;
  for (const c of candles) {
    count += 1;
    if (prevClose === null) {
      prevClose = c.c;
      continue;
    }
    const tr = Math.max(c.h - c.l, Math.abs(c.h - prevClose), Math.abs(c.l - prevClose));
    if (count < period + 1) {
      trSum += tr;
    } else if (count === period + 1) {
      atr = (trSum + tr) / period;
    } else if (atr !== null) {
      atr = (atr * (period - 1) + tr) / period;
    }
    prevClose = c.c;
  }
  return atr;
}
