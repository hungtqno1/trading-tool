/**
 * State machine cua ExecutionIntent — GD8 S2 (R3 §2.5).
 *
 * Brief thang khi mau thuan voi R3: PARTIALLY_FILLED duoc di tiep sang
 * FILLED / PARTIALLY_FILLED (khop them 1 phan) / CLOSED; UNKNOWN giu
 * nguyen duoc (UNKNOWN -> UNKNOWN). REJECTED / EXPIRED /
 * CANCELLED_BY_USER / CLOSED la trang thai cuoi — khong di tiep.
 * Moi chuyen doi deu tra ban Intent MOI (khong mutate ban cu); tang
 * service ghi OrderEvent + luu DB (xem execution-log.ts).
 */

import { CONFIRM_TIMEOUT_MS, type ExecutionIntent, type IntentState } from "./types.js";

/**
 * Chuyen doi cho phep tu moi trang thai. Trang thai cuoi co danh sach rong.
 */
export const ALLOWED_TRANSITIONS: Record<IntentState, IntentState[]> = {
  DRAFT: ["PENDING_RISK"],
  PENDING_RISK: ["REJECTED", "AWAITING_CONFIRM"],
  AWAITING_CONFIRM: ["EXPIRED", "CANCELLED_BY_USER", "SENDING"],
  SENDING: ["SENT", "REJECTED"],
  SENT: ["FILLED", "PARTIALLY_FILLED", "REJECTED", "UNKNOWN"],
  UNKNOWN: ["FILLED", "REJECTED", "UNKNOWN"],
  FILLED: ["CLOSED", "PARTIALLY_CLOSED"],
  PARTIALLY_FILLED: ["CLOSED", "PARTIALLY_FILLED", "FILLED"],
  PARTIALLY_CLOSED: ["CLOSED"],
  REJECTED: [],
  EXPIRED: [],
  CANCELLED_BY_USER: [],
  CLOSED: [],
};

/** true neu duoc phep chuyen tu `from` sang `to`. */
export function canTransition(from: IntentState, to: IntentState): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/**
 * Chuyen Intent sang trang thai moi. Tra ban MOI voi `state` + `updatedAt`
 * cap nhat; ban cu khong doi. Chuyen sai -> throw Error ghi ro from -> to.
 * Ly do chuyen (`reason`) khong nam trong Intent — tang service ghi vao
 * OrderEvent khi goi logOrderEvent().
 */
export function transition(
  intent: ExecutionIntent,
  to: IntentState,
  nowMs: number,
  _reason?: string,
): ExecutionIntent {
  if (!canTransition(intent.state, to)) {
    throw new Error(
      `Chuyển trạng thái lệnh không hợp lệ: ${intent.state} -> ${to} (intent ${intent.id})`,
    );
  }
  return { ...intent, state: to, updatedAt: nowMs };
}

/**
 * true khi hop xac nhan da het han: Intent dang AWAITING_CONFIRM va da
 * qua CONFIRM_TIMEOUT_MS (30 s) ke tu lan cap nhat cuoi.
 */
export function isConfirmExpired(intent: ExecutionIntent, nowMs: number): boolean {
  return intent.state === "AWAITING_CONFIRM" && nowMs - intent.updatedAt > CONFIRM_TIMEOUT_MS;
}
