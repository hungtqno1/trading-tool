/**
 * Helper format thuan cho UI Execution GD8 (ConfirmOrderDialog, OrdersTab,
 * JournalTab, RiskSettingsSection). Khong import React — test duoc trong
 * Node (vitest) ma khong can DOM.
 */
import type { IntentState } from "@goldpulse/execution";

const USD_FORMAT = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const DATE_TIME_FORMAT = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/** So tien USD, vd. "$1,234.56"; null/undefined/NaN -> "—". */
export function formatUsd(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return USD_FORMAT.format(v);
}

/** Gia (khong kem don vi tien), 2 chu so thap phan; null/undefined -> "—". */
export function formatPrice(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return v.toFixed(2);
}

/** Ty le 0..1 -> "12.3%"; null -> "—". */
export function formatPct(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return `${(v * 100).toFixed(1)}%`;
}

/** Profit factor: null -> "—", Infinity -> "∞", con lai 2 chu so. */
export function formatProfitFactor(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  if (v === Number.POSITIVE_INFINITY) return "∞";
  return v.toFixed(2);
}

/**
 * R:R = |TP - entry| / |entry - SL|, tra "2.00:1"; null khi thieu SL/TP
 * hoac entry == SL (mau so 0).
 */
export function formatRr(
  entry: number | null | undefined,
  sl: number | null | undefined,
  tp: number | null | undefined,
): string | null {
  if (
    entry === null ||
    entry === undefined ||
    sl === null ||
    sl === undefined ||
    tp === null ||
    tp === undefined
  ) {
    return null;
  }
  const risk = Math.abs(entry - sl);
  if (risk === 0) return null;
  return `${(Math.abs(tp - entry) / risk).toFixed(2)}:1`;
}

/** Khoang cach gia tuyet doi ($), vd. |entry - SL|; null khi thieu gia. */
export function priceDistance(
  a: number | null | undefined,
  b: number | null | undefined,
): number | null {
  if (a === null || a === undefined || b === null || b === undefined) return null;
  return Math.abs(a - b);
}

/** Rut gon clientOrderId: 8 ky tu dau + "…" + 4 ky tu cuoi. */
export function shortOrderId(id: string): string {
  if (id.length <= 12) return id;
  return `${id.slice(0, 8)}…${id.slice(-4)}`;
}

/** Epoch ms -> ngay + gio (gio Asia/Ho_Chi_Minh, cung tuy chon nhu ALERT_TIME o RightPanel). */
export function formatDateTime(ts: number | null | undefined): string {
  if (ts === null || ts === undefined || !Number.isFinite(ts)) return "—";
  return DATE_TIME_FORMAT.format(new Date(ts));
}

/** So giay con lai toi expiresAtMs (lam tron len, khong am). */
export function secondsRemaining(expiresAtMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000));
}

/** Nhan tieng Viet cho moi IntentState (R3 §2.5). */
export function stateLabel(state: IntentState): string {
  switch (state) {
    case "DRAFT":
      return "Nháp";
    case "PENDING_RISK":
      return "Đang xét rủi ro";
    case "AWAITING_CONFIRM":
      return "Chờ xác nhận";
    case "SENDING":
      return "Đang gửi";
    case "SENT":
      return "Đã gửi";
    case "FILLED":
      return "Đã khớp";
    case "PARTIALLY_FILLED":
      return "Khớp một phần";
    case "REJECTED":
      return "Bị từ chối";
    case "EXPIRED":
      return "Hết hạn";
    case "CANCELLED_BY_USER":
      return "Đã hủy";
    case "UNKNOWN":
      return "Không rõ trạng thái";
    case "CLOSED":
      return "Đã đóng";
    case "PARTIALLY_CLOSED":
      return "Đóng một phần";
  }
}

/** "MUA" / "BÁN" cho OrderSide. */
export function sideLabel(side: "BUY" | "SELL"): string {
  return side === "BUY" ? "MUA" : "BÁN";
}
