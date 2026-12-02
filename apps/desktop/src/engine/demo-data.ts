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

/** Ngay dd/MM/yyyy (UTC) cua 1 timestamp ms — dinh dang on dinh, khong phu thuoc mui gio may. */
export function formatDayMonthYear(ts: number): string {
  const d = new Date(ts);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Nhan demo co ngay fixture (V11-3b, spec §2.2 + R3 §3.1): ngay lay tu
 * timestamp nen dau tien trong CSV, KHONG hard-code — fixture doi ngay
 * thi nhan doi theo. Dinh dang ngay dd/MM/yyyy ca hai ngon ngu.
 */
export function formatDemoDateLabel(candles: readonly Candle[], language: "vi" | "en"): string {
  const firstTs = candles[0]?.ts;
  const date = firstTs !== undefined ? formatDayMonthYear(firstTs) : "—";
  return language === "en"
    ? `DEMO — sample data from ${date}, not live prices`
    : `DEMO — dữ liệu mẫu ngày ${date}, không phải giá live`;
}
