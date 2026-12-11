import type { Candle, HistoryTimeframe } from "./types.js";

/**
 * Kho nen HTF da dong — V11-1b §3 (thiet ke R3).
 *
 * Ly do tach interface rieng: `CandleStore` la M1-only, co hang
 * chuc test GĐ6 + migrateCandleStore + IngestionService dua vao —
 * them HTF vao do la doi hop dong cua 1 interface dang on dinh.
 * HtfCandleStore moi: InMemoryHtfStore (dung cho test + fallback
 * bo nho) va method tren SqlJsCandleStore (xem sqlite-candle-store.ts).
 *
 * Quy tac ghi (giong M1): chi nen da dong (closed: true, khong
 * missing); ghi de theo khoa chinh (symbol, provider, tf, ts).
 * Nen HTF chi den tu provider (tai truc tiep) hoac store (da tai
 * truoc) — KHONG suy tu OHLC, KHONG gop M1 roi gan nhan provider.
 */

export type HtfTimeframe = "H1" | "H4" | "D1";

export const HTF_TIMEFRAMES: readonly HtfTimeframe[] = ["H1", "H4", "D1"];

/** So nen da dong toi thieu/khung truoc khi Decision Engine dung (v1.2 §3, TC-30). */
export const HTF_WARMUP_MIN_CLOSED = 600;

/** So nen HTF toi da tai 1 lan (D-WARM-01: 1000 bucket/khung — du 600 nen giao dich sau khi loc cuoi tuan + ngay le (H1 xau nhat ~640, H4 ~730, D1 ~830); van 1 call/khung Twelve Data (outputsize <= 1001 < 5000), 1 page Binance, 2 calls AllTick nhu cu). */
export const HTF_LOAD_COUNT = 1000;

/** D-WARM-03: cua so leo thang cho 1 lan tu thu lai khung short (1501 <= 5000 outputsize Twelve Data — van 1 call/khung). */
export const HTF_SHORT_LOAD_COUNT = 1500;

/** Thoi gian luu tru theo khung (v1.2 §3): H1 1 nam, H4 2 nam, D1 5 nam. */
export const HTF_RETENTION_DAYS: Record<HtfTimeframe, number> = {
  H1: 365,
  H4: 730,
  D1: 1825,
};

/** Do dai 1 nen HTF tinh bang ms. */
export function htfTimeframeMs(tf: HtfTimeframe): number {
  if (tf === "H1") return 3_600_000;
  if (tf === "H4") return 4 * 3_600_000;
  return 86_400_000;
}

/** So phut cua 1 nen HTF (dung de gop M1 khi can doi chieu). */
export function htfTimeframeMinutes(tf: HtfTimeframe): number {
  if (tf === "H1") return 60;
  if (tf === "H4") return 240;
  return 1440;
}

/** Khung history tuong ung de goi provider.history() cho 1 khung HTF. */
export function htfToHistoryTimeframe(tf: HtfTimeframe): HistoryTimeframe {
  if (tf === "H1") return "1h";
  if (tf === "H4") return "4h";
  return "1day";
}

export interface HtfCandleStore {
  /**
   * Luu nen HTF da dong; ghi de theo khoa chinh (INSERT OR REPLACE).
   * Chi nhan nen closed, khong missing — nen khong dat bi bo qua.
   * Tra ve so nen da ghi. Dung cho luong TAI TRUC TIEP tu provider (§4.3).
   */
  save(symbol: string, provider: string, tf: HtfTimeframe, candles: readonly Candle[]): number;
  /**
   * Luu nen HTF da dong NHUNG chi khi chua co nen cho bucket do
   * (INSERT OR IGNORE). Dung cho luong PERSIST gop tu M1 (§4.3):
   * nen gop khong bao gio ghi de nen provider that da co.
   * Tra ve so nen da ghi them.
   */
  saveIfAbsent(
    symbol: string,
    provider: string,
    tf: HtfTimeframe,
    candles: readonly Candle[],
  ): number;
  /** Nen HTF trong [from, to] (bao gom ca 2 dau), sap xep tang dan theo ts. */
  get(symbol: string, provider: string, tf: HtfTimeframe, from: number, to: number): Candle[];
  /** Nen HTF moi nhat da luu, hoac null neu chua co. */
  latest(symbol: string, provider: string, tf: HtfTimeframe): Candle | null;
  /** So nen HTF da luu cua symbol/provider/khung. */
  count(symbol: string, provider: string, tf: HtfTimeframe): number;
  /** Xoa nen cu hon cutoffMs cua dung khung do (luu tru §1.2). Tra ve so nen da xoa. */
  prune(tf: HtfTimeframe, cutoffMs: number): number;
  /** Xoa toan bo nen cua 1 symbol/provider/khung. */
  clear(symbol: string, provider: string, tf: HtfTimeframe): void;
}

function storeKey(symbol: string, provider: string, tf: HtfTimeframe): string {
  return `${symbol}\n${provider}\n${tf}`;
}

/** Ban implement chay trong Node (Map), dung cho test + fallback bo nho. */
export class InMemoryHtfStore implements HtfCandleStore {
  private readonly data = new Map<string, Map<number, Candle>>();

  private bucket(symbol: string, provider: string, tf: HtfTimeframe): Map<number, Candle> {
    const key = storeKey(symbol, provider, tf);
    let map = this.data.get(key);
    if (map === undefined) {
      map = new Map();
      this.data.set(key, map);
    }
    return map;
  }

  save(symbol: string, provider: string, tf: HtfTimeframe, candles: readonly Candle[]): number {
    const map = this.bucket(symbol, provider, tf);
    let saved = 0;
    for (const c of candles) {
      if (c.closed !== true || c.missing === true) continue;
      map.set(c.ts, { ...c });
      saved += 1;
    }
    return saved;
  }

  saveIfAbsent(
    symbol: string,
    provider: string,
    tf: HtfTimeframe,
    candles: readonly Candle[],
  ): number {
    const map = this.bucket(symbol, provider, tf);
    let saved = 0;
    for (const c of candles) {
      if (c.closed !== true || c.missing === true) continue;
      if (map.has(c.ts)) continue;
      map.set(c.ts, { ...c });
      saved += 1;
    }
    return saved;
  }

  get(symbol: string, provider: string, tf: HtfTimeframe, from: number, to: number): Candle[] {
    const map = this.data.get(storeKey(symbol, provider, tf));
    if (map === undefined) return [];
    return [...map.values()]
      .filter((c) => c.ts >= from && c.ts <= to)
      .sort((a, b) => a.ts - b.ts)
      .map((c) => ({ ...c }));
  }

  latest(symbol: string, provider: string, tf: HtfTimeframe): Candle | null {
    const map = this.data.get(storeKey(symbol, provider, tf));
    if (map === undefined || map.size === 0) return null;
    let best: Candle | null = null;
    for (const c of map.values()) {
      if (best === null || c.ts > best.ts) best = c;
    }
    return best === null ? null : { ...best };
  }

  count(symbol: string, provider: string, tf: HtfTimeframe): number {
    return this.data.get(storeKey(symbol, provider, tf))?.size ?? 0;
  }

  prune(tf: HtfTimeframe, cutoffMs: number): number {
    let removed = 0;
    for (const [key, map] of this.data) {
      if (!key.endsWith(`\n${tf}`)) continue;
      for (const [ts] of [...map]) {
        if (ts < cutoffMs) {
          map.delete(ts);
          removed += 1;
        }
      }
    }
    return removed;
  }

  clear(symbol: string, provider: string, tf: HtfTimeframe): void {
    this.data.delete(storeKey(symbol, provider, tf));
  }
}
