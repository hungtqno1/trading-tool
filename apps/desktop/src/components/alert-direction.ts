import type { AlertSide } from "@goldpulse/alerts";

/**
 * Tu huong hien thi cho canh bao dieu kien (V11-4a, D-51).
 *
 * Chu MUA/BAN chi dung cho "Thiet lap MUA/BAN dat chuan" (tin hieu
 * quyet dinh, V11-4b); moi mat hien thi cua canh bao dieu kien — the
 * rule, nhat ky, selector huong, thong bao sau luu — dung "Tang"/"Giam"
 * (vi) / "Up"/"Down" (en). Gia tri enum "BUY"/"SELL" trong code/JSON
 * khong doi (ky thuat, khong phai mat hien thi).
 *
 * Pure — co test rieng (alert-direction.test.ts).
 */
export function directionLabel(side: AlertSide, language: "vi" | "en"): string {
  if (side === "BUY") return language === "en" ? "Up" : "Tăng";
  return language === "en" ? "Down" : "Giảm";
}
