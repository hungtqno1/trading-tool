import type { Candle } from "./types.js";

/**
 * Heikin Ashi (dac ta GD3 muc 5).
 * HA close = (o+h+l+c)/4; HA open = (HA open truoc + HA close truoc)/2
 * (nen dau: (o+c)/2); HA high = max(h, haOpen, haClose);
 * HA low = min(l, haOpen, haClose). Giu nguyen ts, v, closed,
 * missing, gapFilled. Chi bao luon tinh tren nen goc, khong tinh
 * lai khi doi kieu nen.
 */
export function toHeikinAshi(candles: readonly Candle[]): Candle[] {
  const out: Candle[] = [];
  let prevHaOpen: number | null = null;
  let prevHaClose: number | null = null;
  for (const c of candles) {
    const haClose = (c.o + c.h + c.l + c.c) / 4;
    const haOpen: number =
      prevHaOpen === null || prevHaClose === null
        ? (c.o + c.c) / 2
        : (prevHaOpen + prevHaClose) / 2;
    const haHigh = Math.max(c.h, haOpen, haClose);
    const haLow = Math.min(c.l, haOpen, haClose);
    out.push({
      ts: c.ts,
      o: haOpen,
      h: haHigh,
      l: haLow,
      c: haClose,
      v: c.v,
      closed: c.closed,
      missing: c.missing,
      gapFilled: c.gapFilled,
    });
    prevHaOpen = haOpen;
    prevHaClose = haClose;
  }
  return out;
}
