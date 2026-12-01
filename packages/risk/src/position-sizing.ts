/**
 * Position sizing — GD8 S2, theo R3 §3.2 (công thức chuẩn MT5).
 *
 *   riskAmount  = equity × riskPct
 *   riskPer1Lot = (|entry − stop| / tickSize) × tickValue
 *   vRaw        = riskAmount / riskPer1Lot
 *   vExec       = floor(vRaw / volumeStep) × volumeStep  (làm tròn XUỐNG)
 *
 * ĐỘ LỆCH SO VỚI R3 §3.2 (theo brief GD8 S2 — brief thắng):
 * R3 viết `Vexecutable = clamp(floor(...), volumeMin, volumeMax)` — tức
 * kẹp lot vào [min, max]. Brief chốt KHÔNG clamp:
 *   - vRaw > volumeMax → REJECT LOT_ABOVE_MAX (không kẹp xuống max);
 *   - vExec < volumeMin → REJECT LOT_BELOW_MIN (không làm tròn lên min).
 * Lý do: làm tròn lên / kẹp xuống đều có thể đẩy rủi ro thực tế vượt mức
 * người dùng cho phép. Cần ghi ADR cho điểm lệch này (xem biên bản GD8).
 */
import type { SymbolSpec } from "./types.js";

export type CalcLotResult =
  | { ok: true; lot: number; riskAmount: number; riskPer1Lot: number }
  | { ok: false; code: "INVALID_SL" | "LOT_BELOW_MIN" | "LOT_ABOVE_MAX"; reason: string };

export interface CalcLotArgs {
  equity: number;
  riskPct: number;
  entryPrice: number;
  stopLoss: number;
  spec: SymbolSpec;
  /**
   * Hướng lệnh. Nếu truyền vào thì kiểm tra thêm SL đúng phía
   * (BUY: SL < entry; SELL: SL > entry). Nếu bỏ qua thì chỉ kiểm tra
   * khoảng cách SL (dùng khi bên gọi chưa biết hướng — không khuyến nghị).
   */
  side?: "BUY" | "SELL";
}

/** Đếm số chữ số thập phân của một số (đọc từ dạng thập phân, không E-notation). */
function decimalPlaces(value: number): number {
  const text = value.toString();
  if (text.includes("e") || text.includes("E")) {
    // Dạng 1e-7: lấy số mũ làm số chữ số thập phân.
    const exponent = Number(text.split(/[eE]/)[1]);
    return Number.isFinite(exponent) && exponent < 0 ? -exponent : 0;
  }
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
}

/**
 * Tính lot cho 1 lệnh từ % risk. Pure function, không dùng Date/clock.
 * SL không hợp lệ → INVALID_SL; lot dưới min → LOT_BELOW_MIN;
 * lot thô vượt max → LOT_ABOVE_MAX (không clamp, xem ghi chú đầu file).
 */
export function calcLot(args: CalcLotArgs): CalcLotResult {
  const { equity, riskPct, entryPrice, stopLoss, spec, side } = args;
  const { tickSize, tickValue, volumeMin, volumeMax, volumeStep, stopsLevel } = spec;

  // 1. SL phải hợp lệ: đúng phía (nếu biết hướng) + đủ xa theo stopsLevel.
  // tickSize chính là "point" của broker (R3 §3.2).
  if (!Number.isFinite(entryPrice) || !Number.isFinite(stopLoss)) {
    return {
      ok: false,
      code: "INVALID_SL",
      reason: "Giá vào lệnh hoặc Stop Loss không hợp lệ.",
    };
  }
  if (side === "BUY" && stopLoss >= entryPrice) {
    return {
      ok: false,
      code: "INVALID_SL",
      reason: "Lệnh BUY phải có Stop Loss thấp hơn giá vào lệnh.",
    };
  }
  if (side === "SELL" && stopLoss <= entryPrice) {
    return {
      ok: false,
      code: "INVALID_SL",
      reason: "Lệnh SELL phải có Stop Loss cao hơn giá vào lệnh.",
    };
  }
  const slDistance = Math.abs(entryPrice - stopLoss);
  if (slDistance === 0) {
    return {
      ok: false,
      code: "INVALID_SL",
      reason: "Stop Loss không được bằng giá vào lệnh.",
    };
  }
  const minSlDistance = stopsLevel * tickSize;
  if (slDistance < minSlDistance) {
    return {
      ok: false,
      code: "INVALID_SL",
      reason:
        `Stop Loss quá gần giá vào lệnh (cách ${slDistance}, ` +
        `tối thiểu ${minSlDistance} theo stopsLevel của broker). ` +
        `Hãy nới Stop Loss ra xa hơn.`,
    };
  }

  // 2. Công thức sizing R3 §3.2.
  const riskAmount = equity * riskPct;
  if (!Number.isFinite(riskAmount) || riskAmount <= 0) {
    return {
      ok: false,
      code: "LOT_BELOW_MIN",
      reason:
        "Số tiền rủi ro tính được không hợp lệ (equity hoặc % risk <= 0) — " +
        "không tính được lot tối thiểu.",
    };
  }
  if (!(tickSize > 0) || !(tickValue > 0)) {
    return {
      ok: false,
      code: "LOT_BELOW_MIN",
      reason: "Thông số symbol không hợp lệ (tickSize/tickValue phải > 0) — không tính được lot.",
    };
  }
  const riskPer1Lot = (slDistance / tickSize) * tickValue;
  if (!Number.isFinite(riskPer1Lot) || riskPer1Lot <= 0) {
    return {
      ok: false,
      code: "LOT_BELOW_MIN",
      reason: "Rủi ro cho 1 lot tính được không hợp lệ — không tính được lot.",
    };
  }
  const vRaw = riskAmount / riskPer1Lot;

  // 3. Vượt max → REJECT, không clamp xuống max (lệch R3, theo brief GD8 S2).
  if (vRaw > volumeMax) {
    return {
      ok: false,
      code: "LOT_ABOVE_MAX",
      reason:
        `Lot tính được (${vRaw.toFixed(4)}) vượt khối lượng tối đa của broker ` +
        `(${volumeMax}). Hãy giảm % risk hoặc nới Stop Loss.`,
    };
  }

  // 4. Làm tròn XUỐNG theo volumeStep. Cộng epsilon nhỏ để tránh sai số
  // float (vd. 0.205 / 0.01 = 20.499999... phải ra 20 bước, không phải 19).
  if (!(volumeStep > 0)) {
    return {
      ok: false,
      code: "LOT_BELOW_MIN",
      reason: "Thông số symbol không hợp lệ (volumeStep phải > 0) — không tính được lot.",
    };
  }
  const steps = Math.floor(vRaw / volumeStep + 1e-9);
  const lot = Number((steps * volumeStep).toFixed(decimalPlaces(volumeStep)));

  // 5. Dưới min → REJECT, không làm tròn lên min (R3 §3.2).
  if (lot < volumeMin) {
    return {
      ok: false,
      code: "LOT_BELOW_MIN",
      reason:
        `Lot tính được (${lot}) nhỏ hơn lot tối thiểu của broker (${volumeMin}). ` +
        `Hãy tăng % risk hoặc nới Stop Loss. Không tự làm tròn lên vì sẽ vượt mức rủi ro cho phép.`,
    };
  }

  return { ok: true, lot, riskAmount, riskPer1Lot };
}
