/**
 * Kiểu dữ liệu quản lý rủi ro — GD8 S2 (Paper Execution + RiskGate + Journal).
 * Theo tài liệu R3 "Kien-truc-Lat-cat-MT5-Risk-R3.md" §3.3 (RiskPolicy) và §3.7
 * (RiskGate), với các điểm lệch so với R3 được ghi chú rõ tại chỗ dùng
 * (xem position-sizing.ts: lot vượt max → REJECT thay vì clamp).
 *
 * Mọi thông điệp lỗi/reason đều bằng tiếng Việt để UI hiển thị trực tiếp.
 */

/** Chế độ giao dịch: PAPER (giả lập) hoặc LIVE (tiền thật). */
export type TradingMode = "PAPER" | "LIVE";

/**
 * Chính sách rủi ro — 1 bản ghi cho Paper, 1 bản ghi cho Live (tách riêng,
 * R3 §3.3). Paper không được nới hơn giới hạn Live ở các tham số an toàn.
 */
/**
 * Gia tri NOI LONG dang cho duyet (MT5-19 / R3 §3.4): chi co hieu luc tu
 * ngay effectiveDay (YYYY-MM-DD gio VN) tro di. Trong ngay hien tai, gioi
 * han hieu luc van la gia tri cu — siet ngay, noi tu ngay mai. Nguoi dung
 * dang bi chan vi cham gioi han lo ngay khong the "go" gioi han bang cach
 * tang no trong Settings roi giao dich lai ngay trong ngay.
 */
export interface PendingPolicyIncrease {
  /** Ngay dau tien gia tri noi long co hieu luc (YYYY-MM-DD gio VN). */
  effectiveDay: string;
  /** Gioi han lo ngay moi (lon hon gia tri hieu luc hien tai). */
  dailyLossLimitPct?: number;
  /** So vi the mo toi da moi (lon hon gia tri hieu luc hien tai). */
  maxOpenPositions?: number;
  /**
   * Lot toi da moi; null = bo cap (theo broker) — cung la dang noi long
   * neu gia tri hieu luc hien tai la so. Chi co mat khi noi long maxLot.
   */
  maxLot?: number | null;
}

export interface RiskPolicy {
  mode: TradingMode;
  /** % equity chấp nhận rủi ro cho 1 lệnh (vd. 0.01 = 1%). */
  riskPct: number;
  /** % equity đầu ngày: chạm ngưỡng này thì khóa lệnh mới tới hết ngày. */
  dailyLossLimitPct: number;
  /** Số vị thế GoldPulse được mở cùng lúc. */
  maxOpenPositions: number;
  /** Số Intent đang chờ xác nhận / symbol — cố định 1 ở lát cắt 1 (R3 §3.3). */
  maxPendingIntents: number;
  /** Lot tối đa cho 1 lệnh; null = lấy theo volumeMax của broker. */
  maxLot: number | null;
  /** Số phút tạm hoãn lệnh quanh tin high-impact (0 = tắt). */
  newsPauseMin: number;
  /**
   * Tong rui ro mo toi da (% equity) — V11-4b §6.2 (preset nguoi moi:
   * 2%). Tuy chon: undefined = mac dinh 0,02.
   */
  maxTotalOpenRiskPct?: number;
  /**
   * Drawdown toi da tu dinh von (% equity) — V11-4b §6.2 (preset
   * nguoi moi: 10%). Tuy chon: undefined = mac dinh 0,10.
   */
  maxDrawdownPct?: number;
  /** Symbol được phép giao dịch (tên GoldPulse, map sang broker symbol ở S3). */
  allowedSymbols: string[];
  /** Gia tri noi long dang cho duyet (MT5-19); null/undefined = khong co. */
  pendingIncrease?: PendingPolicyIncrease | null;
  /**
   * S3 §8.3 (Q-02 / MT5-23): lan cuoi user BAM Save o Risk Settings
   * cho mode nay (epoch ms); null = chua bao gio Save (user cu sau
   * ALTER). Chi ExecutionService.savePolicy() set moi (sau khi
   * validate pass); seed/pending KHONG BAO GIO set. Live chi bat khi
   * getRiskPolicy("LIVE").userSavedAt != null.
   */
  userSavedAt?: number | null;
}

/** Symbol mặc định được phép giao dịch (R3 §3.3). */
export const DEFAULT_ALLOWED_SYMBOLS: readonly string[] = [
  "XAUUSD",
  "XAGUSD",
  "BTCUSDT",
  "ETHUSDT",
];

/**
 * Policy mặc định cho PAPER — R3 §3.3: risk 1%/lệnh, daily loss 2%/ngày,
 * tối đa 3 vị thế, tối đa 1 Intent chờ / symbol, news pause 15 phút.
 *
 * D-2 (V11-4b §6.4): risk/lệnh của PAPER là **0,5%** (người mới /
 * Decision), khác LIVE giữ 1% (Q1 MT5 live). Các field khác giữ nguyên.
 */
export const DEFAULT_RISK_POLICY_PAPER: RiskPolicy = {
  mode: "PAPER",
  riskPct: 0.005,
  dailyLossLimitPct: 0.02,
  maxOpenPositions: 3,
  maxPendingIntents: 1,
  maxLot: null,
  newsPauseMin: 15,
  allowedSymbols: [...DEFAULT_ALLOWED_SYMBOLS],
  pendingIncrease: null,
  maxTotalOpenRiskPct: 0.02,
  maxDrawdownPct: 0.1,
};

/**
 * Policy mặc định cho LIVE — giống hệt PAPER (theo brief GD8 S2):
 * thói quen test phải giống thói quen live, không nới Paper hơn Live.
 *
 * D-2 (V11-4b §6.4): LIVE giữ risk 1%/lệnh (Q1 MT5 live) — chi
 * PAPER doi xuong 0,5% (preset nguoi moi / Decision).
 */
export const DEFAULT_RISK_POLICY_LIVE: RiskPolicy = {
  mode: "LIVE",
  riskPct: 0.01,
  dailyLossLimitPct: 0.02,
  maxOpenPositions: 3,
  maxPendingIntents: 1,
  maxLot: null,
  newsPauseMin: 15,
  allowedSymbols: [...DEFAULT_ALLOWED_SYMBOLS],
  pendingIncrease: null,
  maxTotalOpenRiskPct: 0.02,
  maxDrawdownPct: 0.1,
};

/** Phạm vi cho phép người dùng sửa RiskPolicy (R3 §3.3). */
export const RISK_POLICY_LIMITS = {
  riskPct: { min: 0.001, max: 0.05 },
  dailyLossLimitPct: { min: 0.005, max: 0.1 },
  maxOpenPositions: { min: 1, max: 10 },
  /** maxPendingIntents cố định 1, không cho sửa ở lát cắt 1. */
  maxPendingIntents: 1,
  newsPauseMin: { min: 0, max: 60 },
  /** V11-4b §6.4: 0 < pct <= 0,5 (gioi han duoi loai tru 0). */
  maxTotalOpenRiskPct: { min: 0, max: 0.5 },
  /** V11-4b §6.4: 0 < pct <= 0,5 (gioi han duoi loai tru 0). */
  maxDrawdownPct: { min: 0, max: 0.5 },
} as const;

/** Gia tri mac dinh khi RiskPolicy khong ghi 2 field moi (V11-4b §6.2). */
export const DEFAULT_MAX_TOTAL_OPEN_RISK_PCT = 0.02;
export const DEFAULT_MAX_DRAWDOWN_PCT = 0.1;

/**
 * Kiểm tra RiskPolicy. Trả về danh sách lỗi bằng tiếng Việt;
 * mảng rỗng = policy hợp lệ. Không ném lỗi để UI liệt kê hết các lỗi.
 */
export function validateRiskPolicy(policy: RiskPolicy): string[] {
  const errors: string[] = [];

  if (policy.mode !== "PAPER" && policy.mode !== "LIVE") {
    errors.push("Chế độ giao dịch (mode) phải là PAPER hoặc LIVE.");
  }

  if (
    !Number.isFinite(policy.riskPct) ||
    policy.riskPct < RISK_POLICY_LIMITS.riskPct.min ||
    policy.riskPct > RISK_POLICY_LIMITS.riskPct.max
  ) {
    errors.push(
      `Rủi ro mỗi lệnh (riskPct) phải từ ${RISK_POLICY_LIMITS.riskPct.min * 100}% ` +
        `đến ${RISK_POLICY_LIMITS.riskPct.max * 100}% equity.`,
    );
  }

  if (
    !Number.isFinite(policy.dailyLossLimitPct) ||
    policy.dailyLossLimitPct < RISK_POLICY_LIMITS.dailyLossLimitPct.min ||
    policy.dailyLossLimitPct > RISK_POLICY_LIMITS.dailyLossLimitPct.max
  ) {
    errors.push(
      `Giới hạn lỗ ngày (dailyLossLimitPct) phải từ ` +
        `${RISK_POLICY_LIMITS.dailyLossLimitPct.min * 100}% đến ` +
        `${RISK_POLICY_LIMITS.dailyLossLimitPct.max * 100}% equity đầu ngày.`,
    );
  }

  if (
    !Number.isInteger(policy.maxOpenPositions) ||
    policy.maxOpenPositions < RISK_POLICY_LIMITS.maxOpenPositions.min ||
    policy.maxOpenPositions > RISK_POLICY_LIMITS.maxOpenPositions.max
  ) {
    errors.push(
      `Số vị thế mở tối đa (maxOpenPositions) phải là số nguyên từ ` +
        `${RISK_POLICY_LIMITS.maxOpenPositions.min} đến ${RISK_POLICY_LIMITS.maxOpenPositions.max}.`,
    );
  }

  if (policy.maxPendingIntents !== RISK_POLICY_LIMITS.maxPendingIntents) {
    errors.push(
      `Số Intent chờ xác nhận (maxPendingIntents) cố định bằng ${RISK_POLICY_LIMITS.maxPendingIntents}, không được sửa.`,
    );
  }

  if (policy.maxLot !== null && (!Number.isFinite(policy.maxLot) || policy.maxLot <= 0)) {
    errors.push("Lot tối đa mỗi lệnh (maxLot) phải là số dương hoặc để trống (theo broker).");
  }

  if (
    !Number.isInteger(policy.newsPauseMin) ||
    policy.newsPauseMin < RISK_POLICY_LIMITS.newsPauseMin.min ||
    policy.newsPauseMin > RISK_POLICY_LIMITS.newsPauseMin.max
  ) {
    errors.push(
      `Thời gian tạm hoãn quanh tin tức (newsPauseMin) phải là số nguyên từ ` +
        `${RISK_POLICY_LIMITS.newsPauseMin.min} đến ${RISK_POLICY_LIMITS.newsPauseMin.max} phút.`,
    );
  }

  if (!Array.isArray(policy.allowedSymbols) || policy.allowedSymbols.length === 0) {
    errors.push("Danh sách symbol được phép (allowedSymbols) không được để trống.");
  } else {
    const seen = new Set<string>();
    for (const symbol of policy.allowedSymbols) {
      if (typeof symbol !== "string" || symbol.trim() === "") {
        errors.push("Danh sách symbol được phép chứa symbol trống hoặc không hợp lệ.");
        break;
      }
      if (seen.has(symbol)) {
        errors.push(`Danh sách symbol được phép chứa symbol trùng lặp: ${symbol}.`);
        break;
      }
      seen.add(symbol);
    }
  }

  // V11-4b §6.4: 2 field moi tuy chon; khi co thi phai thoa 0 < pct <= 0,5.
  if (
    policy.maxTotalOpenRiskPct !== undefined &&
    (!Number.isFinite(policy.maxTotalOpenRiskPct) ||
      policy.maxTotalOpenRiskPct <= RISK_POLICY_LIMITS.maxTotalOpenRiskPct.min ||
      policy.maxTotalOpenRiskPct > RISK_POLICY_LIMITS.maxTotalOpenRiskPct.max)
  ) {
    errors.push(
      `Tổng rủi ro mở tối đa (maxTotalOpenRiskPct) phải lớn hơn 0% và không quá ` +
        `${RISK_POLICY_LIMITS.maxTotalOpenRiskPct.max * 100}% equity.`,
    );
  }

  if (
    policy.maxDrawdownPct !== undefined &&
    (!Number.isFinite(policy.maxDrawdownPct) ||
      policy.maxDrawdownPct <= RISK_POLICY_LIMITS.maxDrawdownPct.min ||
      policy.maxDrawdownPct > RISK_POLICY_LIMITS.maxDrawdownPct.max)
  ) {
    errors.push(
      `Drawdown tối đa (maxDrawdownPct) phải lớn hơn 0% và không quá ` +
        `${RISK_POLICY_LIMITS.maxDrawdownPct.max * 100}% equity.`,
    );
  }

  if (policy.pendingIncrease !== undefined && policy.pendingIncrease !== null) {
    const p = policy.pendingIncrease;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.effectiveDay)) {
      errors.push(
        "Ngày hiệu lực của giới hạn nới lỏng (pendingIncrease.effectiveDay) phải có dạng YYYY-MM-DD.",
      );
    }
    if (
      p.dailyLossLimitPct !== undefined &&
      (!Number.isFinite(p.dailyLossLimitPct) ||
        p.dailyLossLimitPct < RISK_POLICY_LIMITS.dailyLossLimitPct.min ||
        p.dailyLossLimitPct > RISK_POLICY_LIMITS.dailyLossLimitPct.max)
    ) {
      errors.push(
        `Giới hạn lỗ ngày chờ duyệt (pendingIncrease.dailyLossLimitPct) phải từ ` +
          `${RISK_POLICY_LIMITS.dailyLossLimitPct.min * 100}% đến ` +
          `${RISK_POLICY_LIMITS.dailyLossLimitPct.max * 100}% equity đầu ngày.`,
      );
    }
    if (
      p.maxOpenPositions !== undefined &&
      (!Number.isInteger(p.maxOpenPositions) ||
        p.maxOpenPositions < RISK_POLICY_LIMITS.maxOpenPositions.min ||
        p.maxOpenPositions > RISK_POLICY_LIMITS.maxOpenPositions.max)
    ) {
      errors.push(
        `Số vị thế mở tối đa chờ duyệt (pendingIncrease.maxOpenPositions) phải là số nguyên từ ` +
          `${RISK_POLICY_LIMITS.maxOpenPositions.min} đến ${RISK_POLICY_LIMITS.maxOpenPositions.max}.`,
      );
    }
    if (
      p.maxLot !== undefined &&
      p.maxLot !== null &&
      (!Number.isFinite(p.maxLot) || p.maxLot <= 0)
    ) {
      errors.push(
        "Lot tối đa mỗi lệnh chờ duyệt (pendingIncrease.maxLot) phải là số dương hoặc để trống (theo broker).",
      );
    }
  }

  return errors;
}

/**
 * Thông số symbol lấy từ broker (EA GET_SYMBOL_SPEC, R3 §2.4).
 * tickSize ở đây chính là "point" của broker.
 */
export interface SymbolSpec {
  symbol: string;
  /** Bước giá tối thiểu (point), vd. XAUUSD 0.01. */
  tickSize: number;
  /** Giá trị tiền của 1 tick cho 1 lot, đã quy đổi sang tiền tài khoản. */
  tickValue: number;
  /** Khối lượng tối thiểu cho 1 lệnh. */
  volumeMin: number;
  /** Khối lượng tối đa cho 1 lệnh. */
  volumeMax: number;
  /** Bước khối lượng (lot làm tròn xuống theo bước này). */
  volumeStep: number;
  /** Số chữ số thập phân của giá. */
  digits: number;
  /** Khoảng cách tối thiểu từ giá hiện tại tới SL/TP, tính theo point. */
  stopsLevel: number;
  /** Quy mô hợp đồng (vd. XAUUSD 100 oz/lot). */
  contractSize: number;
  /**
   * Đòn bẩy (vd. 100 = 1:100) — CHI CO O PAPER (gia tri mo phong mac
   * dinh; spec that tu broker EA o S3 khong co truong nay). Dung de uoc
   * tinh ky quy trong hop xac nhan (MT5-15P): margin = lot x contractSize
   * x gia vao / leverage. undefined = khong uoc tinh duoc ky quy.
   */
  leverage?: number;
}

/** Ảnh chụp tài khoản tại 1 thời điểm (từ EA GET_ACCOUNT, R3 §2.4). */
export interface AccountSnapshot {
  equity: number;
  balance: number;
  freeMargin: number | null;
  currency: string;
}

/** Mã từ chối của RiskGate (R3 §3.7) + NEWS_PAUSE (hoãn, không phải từ chối). */
export type RejectCode =
  | "KILL_SWITCH_ON"
  | "FEATURE_NOT_ALLOWED"
  | "LIVE_NOT_UNLOCKED"
  | "MARKET_CLOSED"
  | "DATA_NOT_RELIABLE"
  | "NO_SYMBOL_SPEC"
  | "SYMBOL_NOT_ALLOWED"
  | "MAX_POSITIONS"
  | "MAX_PENDING_INTENTS"
  | "RATE_LIMIT"
  | "DAILY_LOSS_LIMIT"
  | "LOT_BELOW_MIN"
  | "LOT_ABOVE_MAX"
  | "INVALID_SL";

/** Kết quả kiểm tra của RiskGate (R3 §3.7). */
export type RiskCheckResult =
  | {
      outcome: "allowed";
      lot: number;
      riskAmount: number;
      /** Các kiểm tra đã qua, mô tả ngắn bằng tiếng Việt (để UI/log). */
      checks: string[];
    }
  | { outcome: "rejected"; code: RejectCode; reason: string }
  | {
      outcome: "needs-sl";
      /** Chưa có Stop Loss (ATR chưa đủ dữ liệu để gợi ý) — hộp xác nhận
       * bắt người dùng nhập SL tay hoặc hủy; sau khi nhập SL thì chạy
       * lại checkRisk đầy đủ trước khi chuyển SENDING (GD8). */
      reason: string;
    }
  | {
      outcome: "deferred";
      code: "NEWS_PAUSE";
      reason: string;
      /** Thời điểm (ms epoch) hết tạm hoãn — Intent được xét lại sau lúc này. */
      deferUntilMs: number;
    };
