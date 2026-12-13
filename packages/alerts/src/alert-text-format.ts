/**
 * Dinh dang text canh bao dung chung (mau R5 2026-12-11): so theo ngon
 * ngu, thoi gian Asia/Ho_Chi_Minh co nhan mui gio, nhan dien rule
 * gia-nguong (1 dieu kien price vs so) + hau to huong theo toan tu.
 *
 * Dung cho NotificationDispatcher (Telegram/toast, nhieu dong) va popup
 * trong app (engine.ts, mot dong) de hai noi nhat quan. packages/alerts
 * khong import i18n cua desktop nen bang chuoi vi/en nam o day.
 */

import type { AlertOperator, AlertRule } from "./types.js";

/** Ngon ngu text canh bao — khop Language cua desktop store. */
export type AlertTextLanguage = "vi" | "en";

function localeOf(lang: AlertTextLanguage): string {
  return lang === "vi" ? "vi-VN" : "en-US";
}

/**
 * So chu so thap phan theo do lon (mau R5 §5, tien le priceDecimals
 * lat 2 SRC-MAP): |gia| >= 100 -> 1, nho hon -> 3.
 */
export function alertPriceDecimals(value: number): number {
  return Math.abs(value) >= 100 ? 1 : 3;
}

/** Gia da dinh dang theo ngon ngu (vd. 3.730,4 / 3,730.4). */
export function formatAlertPrice(value: number, lang: AlertTextLanguage): string {
  const decimals = alertPriceDecimals(value);
  return value.toLocaleString(localeOf(lang), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** Nguong: cung quy tac gia nhung bo so 0 thap phan thua (3583 -> "3.583"). */
export function formatAlertThreshold(value: number, lang: AlertTextLanguage): string {
  return value.toLocaleString(localeOf(lang), {
    minimumFractionDigits: 0,
    maximumFractionDigits: alertPriceDecimals(value),
  });
}

/**
 * Khoang cach gia - nguong co dau, cung so thap phan voi gia
 * (vd. "+147,4" / "-12,5"); bang 0 -> "0" (mau R5 §1.2).
 */
export function formatAlertDistance(diff: number, price: number, lang: AlertTextLanguage): string {
  if (diff === 0) return "0";
  const decimals = alertPriceDecimals(price);
  const abs = Math.abs(diff).toLocaleString(localeOf(lang), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${diff > 0 ? "+" : "-"}${abs}`;
}

/**
 * % khoang cach tren nguong, 2 chu so thap phan co dau (vd. "+4,11%");
 * bang 0 -> "0%". Nguong 0 thi khong tinh duoc -> null (bo phan %,
 * khong bia so).
 */
export function formatAlertDistancePct(
  diff: number,
  threshold: number,
  lang: AlertTextLanguage,
): string | null {
  if (threshold === 0) return diff === 0 ? "0%" : null;
  if (diff === 0) return "0%";
  const pct = (diff / threshold) * 100;
  const abs = Math.abs(pct).toLocaleString(localeOf(lang), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${pct > 0 ? "+" : "-"}${abs}%`;
}

/** R:R 1 chu so thap phan theo ngon ngu (mau R5 §3). */
export function formatAlertRr(value: number, lang: AlertTextLanguage): string {
  return value.toLocaleString(localeOf(lang), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

/** Diem 0-100: toi da 1 chu so thap phan theo ngon ngu (78 -> "78"). */
export function formatAlertScore(value: number, lang: AlertTextLanguage): string {
  return value.toLocaleString(localeOf(lang), {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  });
}

const TIME_PARTS_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour12: false,
});

const MONTH_SHORT_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * Thoi gian Asia/Ho_Chi_Minh co nhan mui gio (mau R5 §5):
 * VI "16:54:00 11/12/2026 (giờ VN)", EN "16:54:00 11 Dec 2026 (VN time)"
 * (thang viet tat tranh doc nham ngay/thang).
 */
export function formatAlertTime(firedAtMs: number, lang: AlertTextLanguage): string {
  const parts = new Map<string, string>();
  for (const part of TIME_PARTS_FORMAT.formatToParts(new Date(firedAtMs))) {
    parts.set(part.type, part.value);
  }
  const time = `${parts.get("hour")}:${parts.get("minute")}:${parts.get("second")}`;
  const day = parts.get("day") ?? "";
  const month = parts.get("month") ?? "";
  const year = parts.get("year") ?? "";
  if (lang === "vi") return `${time} ${day}/${month}/${year} (giờ VN)`;
  const monthShort = MONTH_SHORT_EN[Number(month) - 1] ?? month;
  return `${time} ${Number(day)} ${monthShort} ${year} (VN time)`;
}

/** Dieu kien gia-nguong don (mau R5 §1): toan tu + nguong so. */
export interface PriceThresholdCondition {
  op: AlertOperator;
  threshold: number;
}

const PRICE_THRESHOLD_OPS: ReadonlySet<AlertOperator> = new Set([
  ">=",
  ">",
  "<=",
  "<",
  "crossAbove",
  "crossBelow",
  "==",
]);

/**
 * Nhan dien rule gia-nguong: dung 1 dieu kien, left === "price",
 * right la so huu han, toan tu co hau to huong trong mau R5 §1.1
 * (enterZone/exitZone di mau dieu kien chung). Khong khop -> null.
 */
export function priceThresholdCondition(rule: AlertRule): PriceThresholdCondition | null {
  if (rule.conditions.length !== 1) return null;
  const condition = rule.conditions[0];
  if (condition === undefined || condition.left !== "price") return null;
  if (typeof condition.right !== "number" || !Number.isFinite(condition.right)) return null;
  if (!PRICE_THRESHOLD_OPS.has(condition.op)) return null;
  return { op: condition.op, threshold: condition.right };
}

/**
 * Cum huong theo toan tu (mau R5 §1.1). >= / <= la TRANG THAI
 * ("gia tren/duoi nguong"), chi crossAbove/crossBelow moi "da cat" —
 * khong ghi "da vuot" cho >= / <=.
 */
export function alertDirectionPhrase(op: AlertOperator, lang: AlertTextLanguage): string {
  switch (op) {
    case ">=":
    case ">":
      return lang === "vi" ? "giá trên ngưỡng" : "above threshold";
    case "<=":
    case "<":
      return lang === "vi" ? "giá dưới ngưỡng" : "below threshold";
    case "crossAbove":
      return lang === "vi" ? "đã cắt lên trên ngưỡng" : "crossed above threshold";
    case "crossBelow":
      return lang === "vi" ? "đã cắt xuống dưới ngưỡng" : "crossed below threshold";
    default:
      return lang === "vi" ? "giá bằng ngưỡng" : "price at threshold";
  }
}
