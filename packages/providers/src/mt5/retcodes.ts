/**
 * Bang retcode MQL5 -> trang thai lenh — S3 (ADR-0052 §2.4, kiem chung
 * tu MQL5 docs theo lat cat §2.7).
 *
 * TS KHONG tu dich retcode thanh cau chung chung — UI hien `retcode +
 * retcodeText + dien giai tieng Viet` (retcodeText la ten ma + comment
 * broker nguyen van tu EA). Moi response (ke ca loi) deu ghi log
 * (raw retcode + comment broker) o tang service.
 *
 * O-S3-5 — DA XAC MINH (2026-12-07, PR B, khi code EA): 10019 =
 * TRADE_RETCODE_NO_MONEY ("There is not enough money to complete
 * the request") — MQL5 Reference, "Return Codes of the Trade Server"
 * (mql5.com/en/docs/constants/errorswarnings/enum_trade_return_codes).
 * Ghi ca trong header mt5-ea/GoldPulseBridge.mq5.
 */

import type { OrderResult } from "@goldpulse/execution";

/** Ket qua map cua 1 retcode (khong tinh timeout / mat ket noi — 2 truong hop do transport xu ly rieng). */
export type Mt5OrderOutcome = "FILLED" | "PARTIALLY_FILLED" | "REJECTED" | "UNKNOWN";

export interface RetcodeInfo {
  retcode: number;
  /** Ten ma ngan (REQUOTE, INVALID_VOLUME...) — dung cho rejectCode. */
  code: string;
  status: Mt5OrderOutcome;
  /** Dien giai tieng Viet (khong thay the retcodeText nguyen van cua broker). */
  explanationVi: string;
  /** true = lenh cho (10008) — khong ky vong o S3 (chi market), ghi note + log. */
  pendingNote: boolean;
}

export const MT5_RETCODE_DONE = 10009;
export const MT5_RETCODE_PLACED = 10008;
export const MT5_RETCODE_DONE_PARTIAL = 10010;
export const MT5_RETCODE_REQUOTE = 10004;
export const MT5_RETCODE_REJECT = 10006;
export const MT5_RETCODE_ERROR = 10011;
export const MT5_RETCODE_TIMEOUT = 10012;
export const MT5_RETCODE_INVALID = 10013;
export const MT5_RETCODE_INVALID_VOLUME = 10014;
export const MT5_RETCODE_INVALID_PRICE = 10015;
export const MT5_RETCODE_INVALID_STOPS = 10016;
export const MT5_RETCODE_TRADE_DISABLED = 10017;
export const MT5_RETCODE_MARKET_CLOSED = 10018;
export const MT5_RETCODE_NO_MONEY = 10019;

const KNOWN: Record<number, Omit<RetcodeInfo, "retcode">> = {
  [MT5_RETCODE_DONE]: {
    code: "DONE",
    status: "FILLED",
    explanationVi: "Lệnh đã khớp hoàn toàn.",
    pendingNote: false,
  },
  [MT5_RETCODE_PLACED]: {
    code: "PLACED",
    status: "FILLED",
    explanationVi: "Lệnh chờ đã được đặt (không kỳ vọng ở S3 — S3 chỉ dùng lệnh thị trường).",
    pendingNote: true,
  },
  [MT5_RETCODE_DONE_PARTIAL]: {
    code: "DONE_PARTIAL",
    status: "PARTIALLY_FILLED",
    explanationVi: "Lệnh khớp một phần — phần còn lại không tự gửi thêm.",
    pendingNote: false,
  },
  [MT5_RETCODE_REQUOTE]: {
    code: "REQUOTE",
    status: "REJECTED",
    explanationVi: "Giá đã đổi (requote) — xác nhận lại với giá mới để gửi lại (tối đa 1 lần).",
    pendingNote: false,
  },
  [MT5_RETCODE_REJECT]: {
    code: "REJECT",
    status: "REJECTED",
    explanationVi: "Broker từ chối lệnh.",
    pendingNote: false,
  },
  [MT5_RETCODE_ERROR]: {
    code: "ERROR",
    status: "UNKNOWN",
    explanationVi:
      "Broker báo lỗi khi thực hiện — trạng thái lệnh chưa xác định, cần đồng bộ vị thế.",
    pendingNote: false,
  },
  [MT5_RETCODE_TIMEOUT]: {
    code: "TIMEOUT",
    status: "UNKNOWN",
    explanationVi:
      "Broker hết thời gian xử lý — trạng thái lệnh chưa xác định, cần đồng bộ vị thế.",
    pendingNote: false,
  },
  [MT5_RETCODE_INVALID]: {
    code: "INVALID",
    status: "REJECTED",
    explanationVi: "Lệnh không hợp lệ (lỗi code — cần sửa code, không phải lỗi người dùng).",
    pendingNote: false,
  },
  [MT5_RETCODE_INVALID_VOLUME]: {
    code: "INVALID_VOLUME",
    status: "REJECTED",
    explanationVi: "Khối lượng không hợp lệ — kiểm tra min/max/step của broker.",
    pendingNote: false,
  },
  [MT5_RETCODE_INVALID_PRICE]: {
    code: "INVALID_PRICE",
    status: "REJECTED",
    explanationVi: "Giá không hợp lệ — kiểm tra làm tròn theo digits của broker.",
    pendingNote: false,
  },
  [MT5_RETCODE_INVALID_STOPS]: {
    code: "INVALID_STOPS",
    status: "REJECTED",
    explanationVi: "SL/TP quá gần giá — kiểm tra stopsLevel của broker.",
    pendingNote: false,
  },
  [MT5_RETCODE_TRADE_DISABLED]: {
    code: "TRADE_DISABLED",
    status: "REJECTED",
    explanationVi: "Giao dịch đang tắt — kiểm tra Algo Trading và quyền giao dịch.",
    pendingNote: false,
  },
  [MT5_RETCODE_MARKET_CLOSED]: {
    code: "MARKET_CLOSED",
    status: "REJECTED",
    explanationVi: "Thị trường đang đóng cửa — không gửi lại tới khi mở cửa.",
    pendingNote: false,
  },
  [MT5_RETCODE_NO_MONEY]: {
    code: "NO_MONEY",
    status: "REJECTED",
    explanationVi: "Không đủ ký quỹ — kiểm tra equity/margin yêu cầu.",
    pendingNote: false,
  },
};

/**
 * Mo ta 1 retcode. Ma khong co trong bang -> UNKNOWN (fail-safe: khong
 * doan trang thai lenh — de dong bo vi the xac dinh; ghi log raw retcode).
 * Leech thiet ke §2.4 dong "Khac": thiet ke de ngo "REJECTED hoac UNKNOWN
 * tuy EA bao" nhung response PLACE_ORDER khong kem tin hieu rieng nao
 * ngoai retcode, nen ma la -> UNKNOWN de dong bo quyet dinh.
 */
export function describeRetcode(retcode: number): RetcodeInfo {
  const known = KNOWN[retcode];
  if (known !== undefined) return { retcode, ...known };
  return {
    retcode,
    code: `RETCODE_${retcode}`,
    status: "UNKNOWN",
    explanationVi: `Mã trả về không nhận dạng được (${retcode}) — trạng thái lệnh chưa xác định, cần đồng bộ vị thế.`,
    pendingNote: false,
  };
}

/** Ten ma ngan cua 1 retcode (dung cho rejectCode o ExecutionIntent). */
export function retcodeCode(retcode: number): string {
  return describeRetcode(retcode).code;
}

/**
 * Dung OrderResult tu ORDER_RESULT cua EA: map retcode (§2.4) + giu
 * nguyen retcodeText (ten ma + comment broker) + ghep dien giai vi
 * vao reason (kem comment broker neu co). Khong retry o day.
 */
export function orderResultFromOrderResultPayload(
  order: { clientOrderId: string; volume: number },
  payload: {
    retcode: number;
    retcodeText: string | null;
    ticket: string | null;
    volume: number | null;
    price: number | null;
    comment: string | null;
    /** Gia BID/ASK broker luc tra ket qua (co the vang khi EA cu). */
    bid?: number | null;
    ask?: number | null;
  },
): OrderResult {
  const info = describeRetcode(payload.retcode);
  const brokerComment = payload.comment !== null && payload.comment !== "" ? payload.comment : null;
  const reason =
    info.status === "FILLED" && !info.pendingNote
      ? null
      : brokerComment === null
        ? info.explanationVi
        : `${info.explanationVi} Broker: ${brokerComment}`;
  return {
    status: info.status,
    ticket: payload.ticket,
    fillPrice: payload.price,
    volume:
      info.status === "FILLED"
        ? (payload.volume ?? order.volume)
        : info.status === "PARTIALLY_FILLED"
          ? (payload.volume ?? 0)
          : 0,
    reason,
    retcode: payload.retcode,
    retcodeText:
      payload.retcodeText !== null && payload.retcodeText !== ""
        ? payload.retcodeText
        : `TRADE_RETCODE_${info.code}`,
    // S3 PR C: giu bid/ask de service lay gia moi khi retry REQUOTE.
    bid: payload.bid ?? null,
    ask: payload.ask ?? null,
  };
}
