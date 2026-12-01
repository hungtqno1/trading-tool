/**
 * Contract MTF — V11-0 (thiet ke R3 §1.2, doc v1.1 §B/§C).
 *
 * Chi dinh nghia KIEU + validate o V11-0. Logic dong bo/danh gia
 * da khung (alignment, xung dot) thuoc V11-4 — khong co o day.
 */
export interface TimeframeAlignment {
  /** Khung xu huong (vd. "D1"). */
  trendTimeframe: string;
  /** Khung thiet lap (vd. "H1"). */
  setupTimeframe: string;
  /** Khung can thoi diem vao (vd. "M15"). */
  timingTimeframe: string;
  /** true khi 3 khung dong thuan huong. */
  aligned: boolean;
  /** Mo ta xung dot, vd. "D1 tang, H1 giam manh"; null khi khong co xung dot. */
  conflict: string | null;
  /** Khung thieu du lieu -> INSUFFICIENT_DATA / WAIT (khong duoc doan). */
  missingTimeframes: string[];
}

/** Kiem tra cau truc TimeframeAlignment (dung khi doc tu DB/snapshot). */
export function isValidTimeframeAlignment(value: unknown): value is TimeframeAlignment {
  if (typeof value !== "object" || value === null) return false;
  const a = value as Record<string, unknown>;
  if (
    typeof a["trendTimeframe"] !== "string" ||
    a["trendTimeframe"] === "" ||
    typeof a["setupTimeframe"] !== "string" ||
    a["setupTimeframe"] === "" ||
    typeof a["timingTimeframe"] !== "string" ||
    a["timingTimeframe"] === "" ||
    typeof a["aligned"] !== "boolean" ||
    (a["conflict"] !== null && typeof a["conflict"] !== "string") ||
    !Array.isArray(a["missingTimeframes"])
  ) {
    return false;
  }
  return (a["missingTimeframes"] as unknown[]).every((v) => typeof v === "string");
}
