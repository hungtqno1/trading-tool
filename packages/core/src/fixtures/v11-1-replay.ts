/**
 * Fixture replay V11-1 (D-9 / TC-16 / TC-26) — du lieu gia lap cho
 * test Data Quality Gate + stale detection.
 *
 * KHONG export tu index.ts — test import qua duong dan tuong doi.
 * Cac builder tra ve Tick/Candle thuan tuy (khong phu thuoc Hub),
 * dung chung cho test core (market-data-hub.test.ts) va lam tai
 * lieu tai lap cho R7.
 */
import type { Candle, Tick } from "../types.js";

/**
 * Chuoi tick cach deu nhau roi IM LANG (khong co tick nao sau do) —
 * dung de test stale: tick cuoi o baseTs + (count-1)*intervalMs,
 * danh gia stale o moc sau do.
 */
export function staleFeedTicks(
  baseTs: number,
  count: number,
  intervalMs: number,
  price = 3669,
): Tick[] {
  const ticks: Tick[] = [];
  for (let i = 0; i < count; i++) {
    ticks.push({
      symbol: "XAUUSD",
      ts: baseTs + i * intervalMs,
      bid: price,
      ask: price + 0.5,
      last: price,
      volume: 10,
    });
  }
  return ticks;
}

/**
 * Nen M1 co volume = 0, volumeKind "tick" (AllTick) — dung cho TC-26:
 * chi bao volume phai bao "unavailable" khi volumeUnusable.
 */
export function zeroVolumeCandles(baseTs: number, count: number, price = 3669): Candle[] {
  const candles: Candle[] = [];
  for (let i = 0; i < count; i++) {
    candles.push({
      ts: baseTs + i * 60_000,
      o: price,
      h: price,
      l: price,
      c: price,
      v: 0,
      closed: true,
      volumeKind: "tick",
    });
  }
  return candles;
}
