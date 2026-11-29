import { CandleAggregator } from "./candle-aggregator.js";
import type { Candle } from "./types.js";

/**
 * Lop luu tru nen M1 — mo rong da nguon (doc muc 10).
 *
 * Quy tac:
 * - Chi luu nen M1 goc; nen khung gop (M5/M15/...) duoc tinh lai tu M1
 *   khi doc (xem getAggregated), khong luu rieng.
 * - Giu toi da 180 ngay M1 (muc 10): prune() xoa nen cu hon moc cat.
 * - Interface nay duoc thiet ke de ban luu ben (SQLite qua
 *   tauri-plugin-sql tren may Windows, Rust chi lam SQL — xem
 *   apps/desktop/src-tauri/src/main.rs) noi vao o Giai doan 3/6 ma
 *   khong doi nguoi goi. Trong pham vi nay chi co ban InMemory
 *   (chay duoc trong Node de test); KHONG implement SQLite o day.
 */

export const MINUTE_MS = 60_000;

/** So ngay M1 toi da duoc giu (doc muc 10). */
export const M1_RETENTION_DAYS = 180;
export const M1_RETENTION_MS = M1_RETENTION_DAYS * 86_400_000;

/** Moc cat giu lai: nen co ts < cutoffMs se bi prune. */
export function retentionCutoff(nowMs: number, days: number = M1_RETENTION_DAYS): number {
  if (!Number.isFinite(days) || days <= 0) {
    throw new Error(`So ngay giu lai phai > 0, nhan duoc: ${days}`);
  }
  return nowMs - days * 86_400_000;
}

/** Khoang thoi gian thieu nen: [from, to] la moc mo nen M1 (bao gom ca 2 dau). */
export interface GapRange {
  from: number;
  to: number;
}

export interface CandleStore {
  /** Luu (ghi de theo ts neu trung) mot lo nen M1. Tra ve so nen da ghi. */
  save(symbol: string, candles: readonly Candle[]): number;
  /** Nen M1 trong [from, to] (bao gom ca 2 dau), sap xep tang dan theo ts. */
  get(symbol: string, from: number, to: number): Candle[];
  /** Nen khung N phut gop lai tu M1 da luu (chi tu nen M1 da dong). */
  getAggregated(symbol: string, timeframeMinutes: number, from: number, to: number): Candle[];
  /** Cac khoang phut M1 con thieu trong [from, to] (moc phut, bao gom ca 2 dau). */
  findGaps(symbol: string, from: number, to: number): GapRange[];
  /** Nen M1 moi nhat da luu, hoac null neu chua co. */
  latest(symbol: string): Candle | null;
  /** So nen M1 da luu cua symbol. */
  count(symbol: string): number;
  /** Danh sach symbol da co du lieu. */
  symbols(): string[];
  /** Xoa toan bo nen co ts < cutoffMs (moi symbol). Tra ve so nen da xoa. */
  prune(cutoffMs: number): number;
  /** Xoa toan bo nen cua mot symbol. */
  clear(symbol: string): void;
}

/** Ban implement chay trong Node (Map + sap xep theo ts), dung cho test va dev. */
export class InMemoryCandleStore implements CandleStore {
  private readonly data = new Map<string, Map<number, Candle>>();

  save(symbol: string, candles: readonly Candle[]): number {
    let byTs = this.data.get(symbol);
    if (!byTs) {
      byTs = new Map<number, Candle>();
      this.data.set(symbol, byTs);
    }
    for (const c of candles) {
      byTs.set(c.ts, { ...c });
    }
    return candles.length;
  }

  get(symbol: string, from: number, to: number): Candle[] {
    const byTs = this.data.get(symbol);
    if (!byTs) return [];
    return [...byTs.values()]
      .filter((c) => c.ts >= from && c.ts <= to)
      .sort((a, b) => a.ts - b.ts)
      .map((c) => ({ ...c }));
  }

  getAggregated(symbol: string, timeframeMinutes: number, from: number, to: number): Candle[] {
    const m1 = this.get(symbol, from, to).filter((c) => c.closed === true);
    return CandleAggregator.aggregate(m1, timeframeMinutes);
  }

  findGaps(symbol: string, from: number, to: number): GapRange[] {
    const byTs = this.data.get(symbol);
    const start = Math.ceil(from / MINUTE_MS) * MINUTE_MS;
    const end = Math.floor(to / MINUTE_MS) * MINUTE_MS;
    const gaps: GapRange[] = [];
    let gapStart: number | null = null;
    let prev = -1;
    for (let ts = start; ts <= end; ts += MINUTE_MS) {
      const missing = byTs === undefined || !byTs.has(ts);
      if (missing) {
        if (gapStart === null) gapStart = ts;
        prev = ts;
      } else if (gapStart !== null) {
        gaps.push({ from: gapStart, to: prev });
        gapStart = null;
      }
    }
    if (gapStart !== null) gaps.push({ from: gapStart, to: prev });
    return gaps;
  }

  latest(symbol: string): Candle | null {
    const byTs = this.data.get(symbol);
    if (!byTs || byTs.size === 0) return null;
    let maxTs = -Infinity;
    for (const ts of byTs.keys()) {
      if (ts > maxTs) maxTs = ts;
    }
    const c = byTs.get(maxTs);
    return c === undefined ? null : { ...c };
  }

  count(symbol: string): number {
    return this.data.get(symbol)?.size ?? 0;
  }

  symbols(): string[] {
    return [...this.data.keys()];
  }

  prune(cutoffMs: number): number {
    let removed = 0;
    for (const byTs of this.data.values()) {
      for (const ts of [...byTs.keys()]) {
        if (ts < cutoffMs) {
          byTs.delete(ts);
          removed++;
        }
      }
    }
    return removed;
  }

  clear(symbol: string): void {
    this.data.delete(symbol);
  }
}
