/**
 * Helper thuan cho cham diem v1.2 §5 (D-24, R3 Q5): phep tinh tren
 * output cua chi bao da co (ATR, Bollinger, volume/SMA20, RSI) — KHONG
 * phai chi bao moi, khong dang ky registry. Duoc scoring o V11-4b
 * dung truc tiep tren chuoi da luu; moi ham deu deterministic, khong
 * doi trang thai, tra null thay vi bia so khi du lieu thieu.
 */

/** Trung binh cong cua `period` gia tri cuoi; null khi thieu/khong hop le. */
export function movingAverage(values: readonly (number | null)[], period: number): number | null {
  if (!Number.isInteger(period) || period < 1) return null;
  if (values.length < period) return null;
  const win = values.slice(-period);
  let sum = 0;
  for (const v of win) {
    if (v === null || v === undefined || !Number.isFinite(v)) return null;
    sum += v;
  }
  return sum / period;
}

/**
 * RVOL = volume hien tai / SMA(period) cua volume (doc v1.2 §5: V1 dung
 * SMA20). Null khi volume hien tai null/am, cua so thieu gia tri hop
 * le, hoac SMA = 0 (chia cho 0).
 */
export function rvol(volumes: readonly (number | null)[], period = 20): number | null {
  if (volumes.length === 0) return null;
  const latest = volumes[volumes.length - 1];
  if (latest === null || latest === undefined || !Number.isFinite(latest) || latest < 0) {
    return null;
  }
  const sma = movingAverage(volumes, period);
  if (sma === null || sma <= 0) return null;
  return latest / sma;
}

/**
 * Thu hang phan vi (0–100) cua gia tri moi nhat trong `lookback` muc
 * gan nhat (mac dinh 100 nen — doc v1.2 §5: phan vi ATR14/Bollinger).
 * Dinh nghia: (# gia tri <= gia tri moi nhat) / (# gia tri hop le) * 100.
 * Null khi gia tri moi nhat null hoac cua so khong co gia tri hop le.
 */
export function percentileRank(values: readonly (number | null)[], lookback = 100): number | null {
  if (values.length === 0 || lookback < 1) return null;
  const latest = values[values.length - 1];
  if (latest === null || latest === undefined || !Number.isFinite(latest)) return null;
  const win = values.slice(-lookback);
  let count = 0;
  let le = 0;
  for (const v of win) {
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    count += 1;
    if (v <= latest) le += 1;
  }
  if (count === 0) return null;
  return (le / count) * 100;
}

/**
 * MA9 cua RSI (doc v1.2 §5, M2: RSI > MA9 cua RSI) — SMA 9 ky tren
 * chuoi gia tri RSI. Null khi thieu du 9 gia tri hop le.
 */
export function ma9Rsi(rsiValues: readonly (number | null)[]): number | null {
  return movingAverage(rsiValues, 9);
}

/**
 * Do rong Bollinger = (upper - lower) / middle. Null khi thieu gia tri
 * hoac middle = 0. Dung lam dau vao cho percentileRank de cham
 * HIGH_VOLATILITY / RANGE o V11-4b.
 */
export function bollingerBandwidth(
  upper: number | null,
  middle: number | null,
  lower: number | null,
): number | null {
  if (
    upper === null ||
    upper === undefined ||
    middle === null ||
    middle === undefined ||
    lower === null ||
    lower === undefined ||
    !Number.isFinite(upper) ||
    !Number.isFinite(middle) ||
    !Number.isFinite(lower) ||
    middle === 0
  ) {
    return null;
  }
  return (upper - lower) / middle;
}
