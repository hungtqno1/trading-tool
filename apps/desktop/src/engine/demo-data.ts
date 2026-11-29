import type { Candle } from "@goldpulse/core";
import demoCsv from "../demo/xauusd_m1_1day.csv?raw";

/**
 * demo-data.ts (dac ta GD3 muc 2a) — parse CSV demo.
 * Cot: ts,open,high,low,close,volume; bo header; loi dong nao thi
 * throw kem so dong (1-based, tinh ca header).
 */
export function parseCsvCandles(text: string): Candle[] {
  const lines = text.split(/\r?\n/);
  const out: Candle[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]?.trim() ?? "";
    if (line === "") continue;
    if (i === 0 && line.startsWith("ts,")) continue;
    const parts = line.split(",");
    if (parts.length !== 6) {
      throw new Error(`[demo-data] Dong ${i + 1} khong hop le (can 6 cot): ${line}`);
    }
    const [ts, o, h, l, c, v] = parts.map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    if ([ts, o, h, l, c, v].some((n) => !Number.isFinite(n))) {
      throw new Error(`[demo-data] Dong ${i + 1} chua so khong hop le: ${line}`);
    }
    out.push({ ts, o, h, l, c, v, closed: true });
  }
  return out;
}

/**
 * Nen demo M1 (1 ngay, 1440 nen) — du lieu random walk mau, KHONG
 * phai gia that. UI phai ghi ro "Du lieu mau (demo)".
 */
export function loadDemoCandles(): Candle[] {
  return parseCsvCandles(demoCsv);
}
