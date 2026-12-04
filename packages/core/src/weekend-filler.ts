import { goldMarketStatus } from "./gold-market-hours.js";
import type { Candle } from "./types.js";

/**
 * Loc nen filler cuoi tuan cua vang (GĐ6, ADR-0025).
 *
 * Bang chung (docs/ai-improvement-experiments.md muc 2, du lieu that
 * Twelve Data 15/10–29/11/2026, 65.623 nen M1):
 * - Nhan: open dong bang — chu nhat 29/11: dung 1 gia tri open
 *   (3.654,50994) cho ca 823 nen; thu Bay 28/11: 314 gia tri open
 *   khac nhau / 1.440 nen, chuoi open giong nhau dai nhat 663 nen.
 * - Bien do nho ~15 lan: mean true range cua dong cua 0,1356 so voi
 *   gio mo cua 1,9754; median |close-open| cuoi tuan 0,056 so voi
 *   ngay thuong 0,98.
 * - Open lap lai o lag 6 gio: thu 2–thu 6 = 0,00%, chu nhat = 49,32%.
 *   Day la filler tong hop cua nha cung cap, khong phai gia giao dich.
 *
 * QUY TAC: chi ap dung cho vang (XAUUSD/XAGUSD). Trong mot lo nen
 * history, tim chuoi lien tuc cac nen M1 (buoc dung 60.000 ms) co
 * cung gia `open`; neu chuoi dai >= FROZEN_OPEN_RUN_MIN (30 nen)
 * thi loai cac nen cua chuoi nam trong cua so thi truong dong cua
 * (thu Sau 22:00 UTC -> Chu nhat 22:00 UTC).
 *
 * Vi sao nguong 30: tren du lieu that, chuoi open giong nhau dai nhat
 * trong gio mo cua cua ngay thuong la 28 nen (thu Sau 30/10) — nguong 30
 * nam ngay tren muc toi da quan sat duoc cua thi truong that, nen ke ca
 * khi quy tac gio dong cua lech chut it o ranh gioi (DST/broker) thi nen
 * that cung kho dat nguong. Filler cuoi tuan dai 663–823 nen nen van
 * bi bat. Thu Bay 28/11 chi loai duoc 765/1.440 nen (phan con lai co
 * open thay doi, bien do nho) — chap nhan loai mot phan chu khong
 * dung quy tac manh hon (vd. loai het nen trong cua so dong cua) vi
 * quy tac gio dong cua hien tai la don gian hoa, chua theo DST/broker.
 *
 * Gioi han da biet: chuoi chi nhan dien duoc trong pham vi lo nen
 * truyen vao — mot khoang va gap nho (< 30 nen) nam giua chuoi filler
 * se khong bi loc. Thuc te hub tai 5.000 nen va ingestion tai toi
 * thieu 120 phut nen chuoi luon hien day du; patchGaps khoang nho
 * co the sot — chap nhan duoc vi nen sot la thieu so.
 *
 * Khong loc tick realtime: tick la du lieu thoi gian thuc; neu
 * provider stream tick dong bang cuoi tuan thi canh bao da bi tam
 * dung vi thi truong dong cua (MarketDataHub.alertsPaused).
 */

export const FROZEN_OPEN_RUN_MIN = 30;

const MIN_MS = 60_000;

function isGold(symbol: string): boolean {
  return symbol === "XAUUSD" || symbol === "XAGUSD";
}

/**
 * M-01 (V11-4b §7, ADR-0049): 1 nen HTF la filler cuoi tuan khi
 * (a) symbol la vang (XAUUSD/XAGUSD; crypto giao dich 24/7 nen
 * KHONG loc) VA (b) TOAN BO khoang [ts, ts + tfMs) nam trong cua so
 * thi truong dong cua (thu Sau 22:00 UTC -> Chu nhat 22:00 UTC).
 *
 * Nen "choi" giua 2 cua so (vd. H1 thu Sau 21:00-22:00, chua 1 gio
 * giao dich that) -> GIU. D1 thu Bay (toan bo trong cua so) -> LOAI.
 * Khong yeu cau OHLC bang phang.
 *
 * Kiem tra bang 2 dau mut: cua so dong cua la 1 khoang lien tuc
 * (48h) va tfMs <= 24h (D1) nen khong the vuot qua 2 cua so dong
 * cua — dau va cuoi deu dong thi toan bo khoang deu dong.
 */
export function isWeekendFillerCandle(symbol: string, ts: number, tfMs: number): boolean {
  if (!isGold(symbol) || !Number.isFinite(tfMs) || tfMs <= 0) return false;
  if (goldMarketStatus(symbol, ts) !== "closed") return false;
  return goldMarketStatus(symbol, ts + tfMs - 1) === "closed";
}

export interface WeekendFilterResult {
  kept: Candle[];
  dropped: Candle[];
}

/**
 * Loc nen filler khoi mot lo nen history (da sap xep tang dan theo ts
 * hoac chua — ham tu sap xep ban sao). Tra ve ca nen giu lai va nen
 * da loai (theo thu tu ts tang dan). Khong sua mang dau vao.
 */
export function filterWeekendFillerCandles(
  symbol: string,
  candles: readonly Candle[],
): WeekendFilterResult {
  if (!isGold(symbol) || candles.length === 0) {
    return { kept: [...candles], dropped: [] };
  }
  const sorted = [...candles].sort((a, b) => a.ts - b.ts);
  const drop = new Set<number>();
  let runStart = 0;
  for (let i = 1; i <= sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    const continues =
      prev !== undefined && cur !== undefined && cur.ts - prev.ts === MIN_MS && cur.o === prev.o;
    if (continues) continue;
    // Chuoi [runStart, i-1] vua ket thuc.
    if (i - runStart >= FROZEN_OPEN_RUN_MIN) {
      for (let j = runStart; j < i; j++) {
        const c = sorted[j];
        if (c !== undefined && goldMarketStatus(symbol, c.ts) === "closed") {
          drop.add(j);
        }
      }
    }
    runStart = i;
  }
  const kept: Candle[] = [];
  const dropped: Candle[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i];
    if (c === undefined) continue;
    if (drop.has(i)) dropped.push(c);
    else kept.push(c);
  }
  return { kept, dropped };
}
