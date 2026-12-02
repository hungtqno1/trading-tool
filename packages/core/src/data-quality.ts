import type { Candle } from "./types.js";

/**
 * Loai volume cua 1 nen (A3 — doc v1.1 §A3, §G1).
 *
 * - "tick": so luot tick (vd. AllTick XAUUSD — volume = so tick, khong
 *   phai khoi luong giao dich that).
 * - "exchange": khoi luong that tu san giao dich (vd. Binance Spot).
 * - "unknown": khong biet loai — mac dinh cho du lieu cu (truoc v1.1).
 * - "none" (D-18, V11-1b): provider xac nhan KHONG tra volume
 *   (khac "unknown" la chua xac minh).
 *
 * Quy tac A3: KHONG suy doan loai volume khi khong co bang chung.
 * Du lieu khong co nhan loai luon la "unknown", va V11-2 chi dung
 * volume lam feature khi volumeKind != "unknown" va volume hop le.
 */
export type VolumeKind = "tick" | "exchange" | "unknown" | "none";

/** Tat ca gia tri VolumeKind hop le (dung de validate chuoi tu DB/config). */
export const VOLUME_KINDS: readonly VolumeKind[] = ["tick", "exchange", "unknown", "none"];

/** Type guard: true khi value la 1 trong 4 loai volume hop le. */
export function isVolumeKind(value: unknown): value is VolumeKind {
  return value === "tick" || value === "exchange" || value === "unknown" || value === "none";
}

/**
 * Nhan hien thi loai volume (V11-2, theo R5 memo + doc v1.2 §5).
 * "tick" -> "Tick volume" (so luot tick, KHONG phai khoi luong giao
 * dich that); "exchange" -> khoi luong khop lenh that tu san.
 * "unknown" -> chua xac minh duoc loai.
 * "none" (D-18) -> provider khong co volume.
 */
export function volumeKindLabel(kind: VolumeKind): string {
  if (kind === "tick") return "Tick volume";
  if (kind === "exchange") return "Khối lượng khớp lệnh";
  if (kind === "none") return "Không có volume";
  return "Không rõ loại volume";
}

/**
 * Volume cua 1 nen co dung duoc lam feature khong (V11-2 — dung chung
 * cho Volume/OBV/MFI; khac `volumeUnusable` cua computeDataQuality:
 * o day volumeKind "unknown" luon khong dung duoc vi chi bao volume
 * can so lieu that, khong phan biet feature co yeu cau exchange hay
 * khong).
 * - "tick" | "exchange" + volume huu han + >= 0, tru "tick" + volume
 *   <= 0 (TC-26: phut khong co tick nao -> volume khong dung duoc).
 * - "exchange" + volume = 0 la hop le (phut khong co giao dich).
 * - "unknown" (va moi gia tri khac, ke ca "none" cua D-18 o V11-1b)
 *   -> khong dung duoc. Volume am khong bao gio hop le.
 */
export function isVolumeValueUsable(kind: VolumeKind | undefined, volume: number): boolean {
  if (kind !== "tick" && kind !== "exchange") return false;
  if (!Number.isFinite(volume) || volume < 0) return false;
  if (kind === "tick" && volume <= 0) return false;
  return true;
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

/**
 * Trung vi cua 1 mang so (dung cho khoang tick trung vi).
 * Mang rong -> 0. Khong sua mang goc.
 */
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] as number;
  return ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/**
 * Nguong stale (V11-1, D-9 — gia tri khoi tao de kiem chung bang
 * replay, khong phai so cuoi): `max(3 × khoang tick trung vi, 10s)`
 * cho khung M1 live; khung cang lon thi nguong cang lon theo ti le
 * (nhan voi so phut cua khung). Nguong luon cau hinh duoc qua Hub
 * (staleThresholdMs) — ham nay chi tinh gia tri mac dinh khi chua
 * co cau hinh rieng.
 */
export function computeStaleThresholdMs(
  medianTickIntervalMs: number,
  timeframeMinutes = 1,
): number {
  const base =
    Number.isFinite(medianTickIntervalMs) && medianTickIntervalMs > 0
      ? Math.max(3 * medianTickIntervalMs, 10_000)
      : 10_000;
  const tf = Number.isInteger(timeframeMinutes) && timeframeMinutes >= 1 ? timeframeMinutes : 1;
  return base * tf;
}

export interface ComputeDataQualityInput {
  /** Tuoi du lieu (ms); null khi chua co tick nao (cold start — chua danh gia duoc). */
  dataAgeMs: number | null;
  /** Nguong stale (ms) — tu Hub (computeStaleThresholdMs hoac cau hinh). */
  staleThresholdMs: number;
  /** true khi co gap chua va trong cua so can thiet. */
  hasUnpatchedGap: boolean;
  /** true khi provider dang down / mat ket noi. */
  providerDown: boolean;
  /** Spread hien tai; null khi provider khong cung cap bid/ask. */
  spread: number | null;
  /** Nguong spread bat thuong (cau hinh o V11-4); khong co thi spreadAbnormal=false. */
  spreadThreshold?: number;
  /** ATR hien tai (neu co) — dung kem spreadAtrRatio de danh gia spread bat thuong. */
  atr?: number;
  /** Ti le spread/ATR vuot qua thi bat thuong (cau hinh o V11-4). */
  spreadAtrRatio?: number;
  /** Loai volume cua nen (A3). */
  volumeKind: VolumeKind;
  /** Khoi luong cua nen (truong v). */
  volume: number;
  /** true khi feature volume yeu cau khoi luong san giao dich that. */
  requiresExchangeVolume?: boolean;
}

/**
 * Tinh co chat luong du lieu cho 1 snapshot (V11-1).
 *
 * - stale: tuoi du lieu vuot nguong stale. Chua co tick nao
 *   (dataAgeMs null) thi chua danh gia duoc -> stale=false (cold
 *   start grace; trang thai provider tu status$ van chi phoi).
 * - spreadAbnormal: chi tinh khi co nguong cau hinh (spreadThreshold
 *   hoac atr + spreadAtrRatio) — nguong do V11-4 cau hinh; V11-1
 *   chua co nguong thi luon false, khong tu suy doan.
 * - volumeUnusable: volume=0 tren volume tick (vd. AllTick — khong
 *   co tick nao trong phut), hoac volumeKind "unknown" ma feature
 *   yeu cau khoi luong san that. Volume exchange = 0 la hop le (phut
 *   khong co giao dich) nen khong danh la unusable.
 */
export function computeDataQuality(input: ComputeDataQualityInput): DataQuality {
  const age = input.dataAgeMs ?? 0;
  const stale = input.dataAgeMs !== null && input.dataAgeMs > input.staleThresholdMs;
  let spreadAbnormal = false;
  if (input.spread !== null) {
    if (input.spreadThreshold !== undefined && input.spread > input.spreadThreshold) {
      spreadAbnormal = true;
    }
    if (
      input.atr !== undefined &&
      input.spreadAtrRatio !== undefined &&
      input.atr > 0 &&
      input.spread > input.atr * input.spreadAtrRatio
    ) {
      spreadAbnormal = true;
    }
  }
  const volumeUnusable =
    (input.volumeKind === "tick" && input.volume <= 0) ||
    (input.volumeKind === "unknown" && input.requiresExchangeVolume === true);
  return {
    dataAgeMs: age,
    stale,
    hasUnpatchedGap: input.hasUnpatchedGap,
    providerDown: input.providerDown,
    spread: input.spread,
    spreadAbnormal,
    volumeKind: input.volumeKind,
    volumeUnusable,
  };
}
