import type { Candle } from "./types.js";

/**
 * Loai volume cua 1 nen (A3 — doc v1.1 §A3, §G1).
 *
 * - "tick": so luot tick (vd. AllTick XAUUSD — volume = so tick, khong
 *   phai khoi luong giao dich that).
 * - "exchange": khoi luong that tu san giao dich (vd. Binance Spot).
 * - "unknown": khong biet loai — mac dinh cho du lieu cu (truoc v1.1).
 *
 * Quy tac A3: KHONG suy doan loai volume khi khong co bang chung.
 * Du lieu khong co nhan loai luon la "unknown", va V11-2 chi dung
 * volume lam feature khi volumeKind != "unknown" va volume hop le.
 */
export type VolumeKind = "tick" | "exchange" | "unknown";

/** Tat ca gia tri VolumeKind hop le (dung de validate chuoi tu DB/config). */
export const VOLUME_KINDS: readonly VolumeKind[] = ["tick", "exchange", "unknown"];

/** Type guard: true khi value la 1 trong 3 loai volume hop le. */
export function isVolumeKind(value: unknown): value is VolumeKind {
  return value === "tick" || value === "exchange" || value === "unknown";
}

/**
 * Co chat luong du lieu — thiet ke R3 V11-0 §1.1, dung chung cho
 * Decision Gate (V11-4) va DecisionSnapshot.
 *
 * CHI KHAI BAO KIEU o V11-0: khong co ham tinh flags o day.
 * Nguong stale (dataAgeMs bao nhieu thi stale) va nguong spread
 * bat thuong thuoc V11-1 / V11-4 — khong hard-code o day.
 */
export interface DataQuality {
  /** Tuoi du lieu (ms) tai thoi diem snapshot. */
  dataAgeMs: number;
  /** true khi du lieu qua cu so voi nguong stale (nguong o V11-1). */
  stale: boolean;
  /** true khi co gap chua va trong cua so can thiet. */
  hasUnpatchedGap: boolean;
  /** true khi provider dang down / mat ket noi. */
  providerDown: boolean;
  /** Spread hien tai; null khi provider khong cung cap bid/ask. */
  spread: number | null;
  /** true khi spread vuot nguong cau hinh hoac bat thuong so voi ATR (nguong o V11-4). */
  spreadAbnormal: boolean;
  /** Loai volume cua nen nay (A3). */
  volumeKind: VolumeKind;
  /** true khi volume khong phu hop de dung lam feature (vd. volume=0 tren AllTick). */
  volumeUnusable: boolean;
}

/** Kiem tra cau truc DataQuality (dung khi doc quality_flags JSON tu market_snapshots). */
export function isValidDataQuality(value: unknown): value is DataQuality {
  if (typeof value !== "object" || value === null) return false;
  const q = value as Record<string, unknown>;
  return (
    typeof q["dataAgeMs"] === "number" &&
    Number.isFinite(q["dataAgeMs"]) &&
    typeof q["stale"] === "boolean" &&
    typeof q["hasUnpatchedGap"] === "boolean" &&
    typeof q["providerDown"] === "boolean" &&
    (q["spread"] === null || typeof q["spread"] === "number") &&
    typeof q["spreadAbnormal"] === "boolean" &&
    isVolumeKind(q["volumeKind"]) &&
    typeof q["volumeUnusable"] === "boolean"
  );
}

/** Parse DataQuality tu JSON (quality_flags trong market_snapshots); nem loi khi sai cau truc. */
export function parseDataQuality(json: string): DataQuality {
  const parsed: unknown = JSON.parse(json);
  if (!isValidDataQuality(parsed)) {
    throw new Error("DataQuality JSON khong hop le: thieu truong hoac sai kieu");
  }
  return parsed;
}

/**
 * Loai volume cua 1 nen. Du lieu cu (truoc v1.1) khong co truong
 * volumeKind -> tra "unknown": KHONG suy doan thanh tick hay
 * exchange (A3, TC-26).
 */
export function candleVolumeKind(candle: Candle): VolumeKind {
  return candle.volumeKind ?? "unknown";
}
