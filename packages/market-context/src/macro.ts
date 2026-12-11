/**
 * SRC-MAP lat 1 (phan FRED, thiet ke R3 §3.2) — tinh snapshot boi
 * canh vi mo tu 4 series FRED: DGS10 (loi suat 10 nam, daily),
 * FEDFUNDS (lai suat Fed, monthly), CPIAUCSL (chi so CPI, monthly —
 * hien thi dang CPI 12 thang), UNRATE (that nghiep, monthly).
 *
 * Logic thuan (khong React/Tauri/mang): driver (desktop engine) fetch
 * diem du lieu roi truyen vao day. Quy tac suy giam D-SRC-03: thieu
 * bat ky series nao / khong du diem de tinh ky truoc -> tra null
 * (an the, khong bia so, khong hien nua voi).
 */
import type { MacroContextPoint } from "./types.js";

/** Mot chi so vi mo da tinh: gia tri moi nhat + ky truoc + ngay so lieu. */
export interface MacroIndicator {
  /** Gia tri moi nhat, don vi % (vd. 4.32 nghia la 4,32%). */
  value: number;
  /** Gia tri ky truoc (cung don vi %); null khi khong tinh duoc. */
  previous: number | null;
  /** Thay doi so voi ky truoc (diem %); null khi previous null. */
  change: number | null;
  /** Ngay quan sat cua gia tri moi nhat, "YYYY-MM-DD". */
  date: string;
}

/** Snapshot 4 chi so cho the "Boi canh vi mo" (R3 §3.2). */
export interface MacroSnapshot {
  /** Loi suat trai phieu My 10 nam (DGS10). */
  treasury10y: MacroIndicator;
  /** Lai suat Fed (FEDFUNDS). */
  fedFunds: MacroIndicator;
  /** Lam phat CPI 12 thang, tinh tu chi so CPIAUCSL. */
  cpi12m: MacroIndicator;
  /** Ti le that nghiep (UNRATE). */
  unemployment: MacroIndicator;
}

/** Khoa cua 4 chi so trong MacroSnapshot — dung cho phat hien ky moi. */
export type MacroIndicatorKey = keyof MacroSnapshot;

/** Diem du lieu tho theo series, driver fetch tu FRED roi truyen vao. */
export interface MacroSeriesPoints {
  treasury10y: readonly MacroContextPoint[];
  fedFunds: readonly MacroContextPoint[];
  cpi: readonly MacroContextPoint[];
  unemployment: readonly MacroContextPoint[];
}

/** Sap xep tang dan theo ngay, bo diem khong huu han / trung ngay (giu diem sau). */
function cleanPoints(points: readonly MacroContextPoint[]): MacroContextPoint[] {
  const byDate = new Map<string, MacroContextPoint>();
  for (const p of points) {
    if (!Number.isFinite(p.value) || !/^\d{4}-\d{2}-\d{2}$/.test(p.date)) continue;
    byDate.set(p.date, p);
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Chi so tu series thang/ngay thuong: moi nhat vs diem ngay truoc do. */
function plainIndicator(points: readonly MacroContextPoint[]): MacroIndicator | null {
  const clean = cleanPoints(points);
  const latest = clean[clean.length - 1];
  const prev = clean[clean.length - 2];
  if (latest === undefined || prev === undefined) return null;
  return {
    value: latest.value,
    previous: prev.value,
    change: latest.value - prev.value,
    date: latest.date,
  };
}

/** Khoa thang "YYYY-MM" cua mot ngay "YYYY-MM-DD". */
function monthKey(date: string): string {
  return date.slice(0, 7);
}

/** Khoa thang lui `months` thang tu khoa thang "YYYY-MM". */
function shiftMonthKey(key: string, months: number): string {
  const year = Number(key.slice(0, 4));
  const month = Number(key.slice(5, 7));
  const total = year * 12 + (month - 1) - months;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
}

/**
 * CPI 12 thang tu chi so CPIAUCSL: (moi nhat / cung thang nam truoc
 * - 1) * 100; ky truoc = CPI 12 thang cua thang truoc do (can them
 * diem cach day 13 thang). Thieu diem nao trong 4 diem can thiet
 * (t, t-1, t-12, t-13) hoac chi so <= 0 -> null (khong bia).
 */
function cpi12mIndicator(points: readonly MacroContextPoint[]): MacroIndicator | null {
  const clean = cleanPoints(points);
  const latest = clean[clean.length - 1];
  if (latest === undefined) return null;
  const byMonth = new Map<string, MacroContextPoint>();
  for (const p of clean) byMonth.set(monthKey(p.date), p);
  const key = monthKey(latest.date);
  const prevMonth = byMonth.get(shiftMonthKey(key, 1));
  const yearAgo = byMonth.get(shiftMonthKey(key, 12));
  const prevYearAgo = byMonth.get(shiftMonthKey(key, 13));
  if (prevMonth === undefined || yearAgo === undefined || prevYearAgo === undefined) {
    return null;
  }
  if (latest.value <= 0 || prevMonth.value <= 0 || yearAgo.value <= 0 || prevYearAgo.value <= 0) {
    return null;
  }
  const value = (latest.value / yearAgo.value - 1) * 100;
  const previous = (prevMonth.value / prevYearAgo.value - 1) * 100;
  return { value, previous, change: value - previous, date: latest.date };
}

/**
 * Dung snapshot tu 4 series. All-or-nothing: bat ky chi so nao khong
 * tinh duoc -> null (the an, khong hien mot phan — D-SRC-03).
 */
export function buildMacroSnapshot(points: MacroSeriesPoints): MacroSnapshot | null {
  const treasury10y = plainIndicator(points.treasury10y);
  const fedFunds = plainIndicator(points.fedFunds);
  const cpi12m = cpi12mIndicator(points.cpi);
  const unemployment = plainIndicator(points.unemployment);
  if (treasury10y === null || fedFunds === null || cpi12m === null || unemployment === null) {
    return null;
  }
  return { treasury10y, fedFunds, cpi12m, unemployment };
}

/**
 * Cac chi so co ngay quan sat MOI HON snapshot truoc (ky moi xuat
 * hien) — co so canh bao "so lieu moi" (R3 §3.2). prev null (lan
 * fetch dau) -> [] : khong canh bao luc khoi dong, tranh spam moi
 * lan mo app.
 */
export function newMacroObservations(
  prev: MacroSnapshot | null,
  next: MacroSnapshot,
): MacroIndicatorKey[] {
  if (prev === null) return [];
  const keys: MacroIndicatorKey[] = ["treasury10y", "fedFunds", "cpi12m", "unemployment"];
  return keys.filter((k) => next[k].date > prev[k].date);
}
