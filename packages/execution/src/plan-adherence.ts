/**
 * Kiem tra lenh co tuan thu Trade Plan khong — V11-5 §8.3.
 *
 * `followedPlan = true` khi CA 3 dieu kien deu dung:
 * (a) |fillPrice − plan.entry| / plan.entry ≤ 0,5% (cung so voi MT5-17
 *     o S3 — dung sai cho phep cua gia khop so voi gia plan);
 * (b) SL/TP luc dat lenh BANG SL/TP cua plan (so sanh so, sai so lam
 *     tron 1e-9);
 * (c) volume == plan.size (so sanh sau khi lam tron theo volumeStep).
 * Thieu 1 trong 3 -> false + ly do (ghi vao note cua journal).
 * Khong co plan (lenh tay / lenh cu) -> null (KHONG phai ket luan).
 *
 * TradePlanLike la dang rut gon cua TradePlan (D-63) — chi lay 4 truong
 * can de kiem tra, tranh import @goldpulse/decision vao execution
 * (execution chi phu thuoc core + risk).
 */

/** Dang rut gon cua TradePlan (D-63) — chi cac truong can de kiem tra tuan thu. */
export interface TradePlanLike {
  entry: number;
  sl: number;
  tp1: number;
  /** Lot theo plan (da lam tron xuong theo volumeStep); null khi SPEC_MISSING. */
  size: number | null;
}

/** Dung sai gia khop so voi gia plan: 0,5% (cung so voi MT5-17 o S3). */
export const PLAN_ENTRY_TOLERANCE_PCT = 0.005;

/** Dung sai lam tron khi so sanh SL/TP bang so. */
export const PLAN_PRICE_EPSILON = 1e-9;

export interface PlanAdherenceInput {
  /** Gia khop thuc te (fill price). */
  fillPrice: number;
  /** SL luc dat lenh; null = khong dat SL. */
  stopLoss: number | null;
  /** TP luc dat lenh; null = khong dat TP. */
  takeProfit: number | null;
  /** Volume da khop. */
  volume: number;
  /** Buoc lam tron volume cua symbol (vd. 0,01); dung de so sanh (c). */
  volumeStep: number;
}

export interface PlanAdherenceResult {
  followed: boolean;
  /** Ly do khi khong tuan thu (rong khi tuan thu) — ghi vao note. */
  reasons: string[];
}

/**
 * Kiem tra 1 lenh da khop co tuan thu plan khong. Tra null khi khong co
 * plan (lenh tay / lenh cu) — goi ham nay chi khi co plan.
 */
export function checkFollowedPlan(
  plan: TradePlanLike | null | undefined,
  fill: PlanAdherenceInput,
): PlanAdherenceResult | null {
  if (plan === null || plan === undefined) return null;
  const reasons: string[] = [];

  // (a) Gia khop lech <= 0,5% so voi gia plan.
  if (!Number.isFinite(fill.fillPrice) || !Number.isFinite(plan.entry) || plan.entry === 0) {
    reasons.push("không so sánh được giá khớp với plan");
  } else {
    const deviation = Math.abs(fill.fillPrice - plan.entry) / Math.abs(plan.entry);
    if (deviation > PLAN_ENTRY_TOLERANCE_PCT) {
      const pct = (deviation * 100).toFixed(1).replace(".", ",");
      reasons.push(`vào lệch ${pct}% so với plan (giới hạn 0,5%)`);
    }
  }

  // (b) SL/TP luc dat lenh bang SL/TP cua plan (sai so lam tron 1e-9).
  // Plan luon co SL (SL = invalidation ± 0,5xATR, fallback entry ∓ 1,5xATR);
  // TP1 cua plan la muc chot loi dau tien — lenh phai dat dung muc do.
  if (
    fill.stopLoss === null ||
    !Number.isFinite(fill.stopLoss) ||
    Math.abs(fill.stopLoss - plan.sl) > PLAN_PRICE_EPSILON
  ) {
    reasons.push("SL đặt lệnh khác SL của plan");
  }
  if (
    fill.takeProfit === null ||
    !Number.isFinite(fill.takeProfit) ||
    Math.abs(fill.takeProfit - plan.tp1) > PLAN_PRICE_EPSILON
  ) {
    reasons.push("TP đặt lệnh khác TP1 của plan");
  }

  // (c) Volume khop == plan.size (sau khi lam tron theo volumeStep).
  // SPEC_MISSING (size null): khong kiem tra duoc volume -> ghi ly do
  // (khong the ket luan tuan thu ve khoi luong).
  if (plan.size === null) {
    reasons.push("plan thiếu size (SPEC_MISSING) nên không đối chiếu được khối lượng");
  } else {
    const step = Number.isFinite(fill.volumeStep) && fill.volumeStep > 0 ? fill.volumeStep : 0;
    const roundedVolume = step > 0 ? Math.round(fill.volume / step) * step : fill.volume;
    if (Math.abs(roundedVolume - plan.size) > PLAN_PRICE_EPSILON) {
      reasons.push(`khối lượng ${fill.volume} khác size của plan (${plan.size})`);
    }
  }

  return { followed: reasons.length === 0, reasons };
}
