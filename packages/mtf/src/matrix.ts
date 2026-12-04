/**
 * Ma tran khung MTF — V11-4b §3.1 (v1.2 §6 + D-17), ham thuan.
 *
 * Khung vao lenh (phut) -> khung thiet lap (F1) + khung xu huong (F2):
 * | M1–M5   | M15 | H1  |
 * | M9–M20  | H1  | H4  |
 * | M30–H1  | H4  | D1  |
 * | H4      | D1  | —   (F1 nhan trong so con 1,0) |
 * | D1      | —   | —   (loai nhom MTF khoi A) |
 *
 * D-17: M6–M8 -> hang M1–M5; M21–M29 -> hang M9–M20.
 * R4 (ghi ADR-0049): cac khung app khong cho phep (vd. M2, M7, M90)
 * van map xac dinh — M6–M8 theo D-17; 61–239 phut -> hang M30–H1
 * (thiet lap H4, xu huong D1); > D1 -> hang D1 (khong MTF).
 * App chi cho M1, M3, M5, M9, M15, M20, M30, M45, H1, H4, D1
 * nen cac truong hop nay khong xay ra trong thuc te.
 */

export interface MtfRow {
  /** Khung thiet lap (F1), phut; null khi khong co. */
  setupTfMinutes: number | null;
  /** Khung xu huong (F2), phut; null khi khong co. */
  trendTfMinutes: number | null;
  /** Trong so con cua F1 trong nhom MTF (0,5, hoac 1,0 khi chi co F1). */
  setupWeight: number;
  /** Trong so con cua F2 trong nhom MTF (0,5, hoac 0 khi khong co F2). */
  trendWeight: number;
  /** true khi khong co khung MTF nao (D1) -> loai nhom MTF khoi A. */
  noMtf: boolean;
}

/** Ma tran khung cho 1 khung vao lenh (tinh bang phut). */
export function mtfRowFor(entryTfMinutes: number): MtfRow {
  if (entryTfMinutes >= 1440) {
    return {
      setupTfMinutes: null,
      trendTfMinutes: null,
      setupWeight: 0,
      trendWeight: 0,
      noMtf: true,
    };
  }
  if (entryTfMinutes >= 240) {
    return {
      setupTfMinutes: 1440,
      trendTfMinutes: null,
      setupWeight: 1,
      trendWeight: 0,
      noMtf: false,
    };
  }
  if (entryTfMinutes >= 30) {
    return {
      setupTfMinutes: 240,
      trendTfMinutes: 1440,
      setupWeight: 0.5,
      trendWeight: 0.5,
      noMtf: false,
    };
  }
  if (entryTfMinutes >= 9) {
    return {
      setupTfMinutes: 60,
      trendTfMinutes: 240,
      setupWeight: 0.5,
      trendWeight: 0.5,
      noMtf: false,
    };
  }
  return {
    setupTfMinutes: 15,
    trendTfMinutes: 60,
    setupWeight: 0.5,
    trendWeight: 0.5,
    noMtf: false,
  };
}

/** Cac khung can warm-up HTF cho 1 khung vao lenh (phut), theo ma tran §3.1. */
export function mtfRequiredTimeframes(entryTfMinutes: number): number[] {
  const row = mtfRowFor(entryTfMinutes);
  const out: number[] = [];
  if (row.setupTfMinutes !== null) out.push(row.setupTfMinutes);
  if (row.trendTfMinutes !== null) out.push(row.trendTfMinutes);
  return out;
}
