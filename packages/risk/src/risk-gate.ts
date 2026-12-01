/**
 * RiskGate — GD8 S2, điểm chặn duy nhất trước khi đặt lệnh (R3 §3.7).
 * KHÔNG import MT5, React, Tauri. Pure function, test được trong Node.
 *
 * THỨ TỰ KIỂM TRA BẮT BUỘC (R3 §3.7 — kiểm tra rẻ + an toàn trước):
 *   1. Kill switch → REJECT KILL_SWITCH_ON
 *   2. FeatureGate (execution.paper/live) → REJECT FEATURE_NOT_ALLOWED
 *   3. mode LIVE mà chưa mở khóa live → REJECT LIVE_NOT_UNLOCKED
 *   4. Thị trường đóng → MARKET_CLOSED; dữ liệu không tin cậy →
 *      DATA_NOT_RELIABLE; thiếu symbol spec → NO_SYMBOL_SPEC;
 *      symbol ngoài policy → SYMBOL_NOT_ALLOWED
 *   5. Trong cửa sổ tạm hoãn tin tức → DEFERRED NEWS_PAUSE (hoãn, không hủy)
 *   6. Vượt max vị thế → MAX_POSITIONS; vượt max Intent chờ / symbol →
 *      MAX_PENDING_INTENTS; gửi quá 5 lệnh/phút → RATE_LIMIT
 *   7. Chạm giới hạn lỗ ngày → DAILY_LOSS_LIMIT
 *   8. calcLot() → INVALID_SL / LOT_BELOW_MIN / LOT_ABOVE_MAX
 *   9. PASS → trả lot + riskAmount để hiện trong hộp xác nhận.
 *
 * Mọi REJECT đều có code + reason tiếng Việt để UI hiện trực tiếp và R7
 * test được từng trường hợp.
 */
import { calcLot } from "./position-sizing.js";
import type { RejectCode, RiskCheckResult, RiskPolicy, SymbolSpec, TradingMode } from "./types.js";

/** Ý định đặt lệnh đưa vào RiskGate (từ alert:confirm, R3 §2.5). */
export interface RiskIntent {
  symbol: string;
  side: "BUY" | "SELL";
  entryPrice: number;
  /** null = chưa có SL (ATR chưa đủ dữ liệu để gợi ý) → kết quả "needs-sl",
   * hộp xác nhận bắt nhập SL tay rồi chạy lại gate trước khi SENDING. */
  stopLoss: number | null;
  takeProfit?: number;
}

/** Toàn bộ ngữ cảnh RiskGate cần để quyết định (bên gọi chuẩn bị sẵn). */
export interface RiskContext {
  /** Thời điểm kiểm tra (ms epoch) — truyền tường minh để test được. */
  nowMs: number;
  killSwitchOn: boolean;
  /** Kết quả FeatureGate.canUse("execution.paper"|"execution.live"). */
  featureAllowed: boolean;
  /** Lý do khi featureAllowed = false (UI hiện đúng lý do này). */
  featureReason: string;
  mode: TradingMode;
  /** Live đã mở khóa có chủ đích chưa (flow §6.2 — demo pass + phê duyệt). */
  liveUnlocked: boolean;
  marketOpen: boolean;
  /** isReliable() của AlertEngine gate (v1.0). */
  isReliable: boolean;
  /** Symbol spec từ broker (EA GET_SYMBOL_SPEC); null = chưa lấy được. */
  symbolSpec: SymbolSpec | null;
  /** Hết thời gian tạm hoãn tin tức (ms epoch); null = không tạm hoãn. */
  newsPausedUntilMs: number | null;
  openPositions: number;
  maxOpenPositions: number;
  /** Số Intent đang chờ xác nhận cho cùng symbol. */
  pendingIntentsForSymbol: number;
  /** Số lệnh đã gửi trong 1 phút vừa qua (giới hạn 5/phút, R3 §3.6). */
  ordersLastMinute: number;
  /** Lỗ trong ngày đã dùng (từ DailyLossTracker.dailyLoss()). */
  dailyLossUsed: number;
  /** Ngưỡng lỗ ngày (từ DailyLossTracker.limitAmount()). */
  dailyLossLimit: number;
  equity: number;
  policy: RiskPolicy;
}

/** Giới hạn số lệnh gửi trong 1 phút (R3 §3.6 — chống spam khi nhiều rule cùng CONFIRM). */
export const MAX_ORDERS_PER_MINUTE = 5;

function reject(code: RejectCode, reason: string): RiskCheckResult {
  return { outcome: "rejected", code, reason };
}

/**
 * Kiểm tra 1 Intent. Trả về allowed (kèm lot + riskAmount + checks),
 * rejected (kèm code + reason tiếng Việt), hoặc deferred khi đang tạm
 * hoãn vì tin tức.
 */
export function checkRisk(intent: RiskIntent, ctx: RiskContext): RiskCheckResult {
  const checks: string[] = [];

  // (1) Kill switch — chặn mọi cảnh báo/lệnh mới.
  if (ctx.killSwitchOn) {
    return reject(
      "KILL_SWITCH_ON",
      "Kill switch đang BẬT (DỪNG KHẨN) — mọi lệnh mới đều bị chặn. " +
        "Tắt kill switch sau khi đã kiểm tra trạng thái tài khoản.",
    );
  }
  checks.push("Kill switch đang tắt");

  // (2) Quyền tính năng (license/trial/admin).
  if (!ctx.featureAllowed) {
    return reject("FEATURE_NOT_ALLOWED", ctx.featureReason);
  }
  checks.push("Đã có quyền thực thi");

  // (3) Live phải mở khóa có chủ đích (không tự chuyển sang LIVE).
  if (ctx.mode === "LIVE" && !ctx.liveUnlocked) {
    return reject(
      "LIVE_NOT_UNLOCKED",
      "Chế độ LIVE chưa được mở khóa. Hãy hoàn thành flow mở khóa live " +
        "(chạy Paper thành công, kết nối EA, đọc tuyên bố rủi ro) trước khi đặt lệnh tiền thật.",
    );
  }
  checks.push(ctx.mode === "LIVE" ? "Chế độ LIVE đã mở khóa" : "Chế độ PAPER");

  // (4) Thị trường / dữ liệu / symbol spec / symbol cho phép.
  if (!ctx.marketOpen) {
    return reject("MARKET_CLOSED", "Thị trường đang đóng — không đặt lệnh ngoài giờ giao dịch.");
  }
  checks.push("Thị trường đang mở");
  if (!ctx.isReliable) {
    return reject(
      "DATA_NOT_RELIABLE",
      "Dữ liệu thị trường chưa đủ tin cậy (chưa đủ dữ liệu thật / đang mất nguồn) — không đặt lệnh.",
    );
  }
  checks.push("Dữ liệu thị trường tin cậy");
  if (ctx.symbolSpec === null) {
    return reject(
      "NO_SYMBOL_SPEC",
      `Chưa lấy được thông số symbol ${intent.symbol} từ broker — kiểm tra kết nối EA và symbol map.`,
    );
  }
  checks.push("Đã có thông số symbol từ broker");
  if (!ctx.policy.allowedSymbols.includes(intent.symbol)) {
    return reject(
      "SYMBOL_NOT_ALLOWED",
      `Symbol ${intent.symbol} không nằm trong danh sách symbol được phép giao dịch.`,
    );
  }
  checks.push(`Symbol ${intent.symbol} được phép giao dịch`);

  // (5) Tạm hoãn vì tin tức — HOÃN (deferred), không phải từ chối.
  if (ctx.newsPausedUntilMs !== null && ctx.nowMs < ctx.newsPausedUntilMs) {
    const secondsLeft = Math.ceil((ctx.newsPausedUntilMs - ctx.nowMs) / 1000);
    return {
      outcome: "deferred",
      code: "NEWS_PAUSE",
      reason:
        `Đang trong cửa sổ tạm hoãn vì tin tức quan trọng — lệnh được hoãn ` +
        `${secondsLeft} giây nữa, không hủy.`,
      deferUntilMs: ctx.newsPausedUntilMs,
    };
  }
  checks.push("Không trong cửa sổ tạm hoãn tin tức");

  // (6) Giới hạn đồng thời: vị thế / Intent chờ / tốc độ gửi lệnh.
  if (ctx.openPositions >= ctx.maxOpenPositions) {
    return reject(
      "MAX_POSITIONS",
      `Đã mở tối đa ${ctx.maxOpenPositions} vị thế GoldPulse — đóng bớt vị thế trước khi mở lệnh mới.`,
    );
  }
  checks.push("Số vị thế đang mở trong giới hạn");
  if (ctx.pendingIntentsForSymbol >= ctx.policy.maxPendingIntents) {
    return reject(
      "MAX_PENDING_INTENTS",
      `Đang có lệnh chờ xác nhận cho symbol ${intent.symbol} — chờ lệnh đó xác nhận hoặc hết hạn trước khi đặt lệnh mới.`,
    );
  }
  checks.push("Không có lệnh chờ xác nhận trùng symbol");
  if (ctx.ordersLastMinute >= MAX_ORDERS_PER_MINUTE) {
    return reject(
      "RATE_LIMIT",
      `Đã gửi ${MAX_ORDERS_PER_MINUTE} lệnh trong 1 phút vừa qua — lệnh được hoãn sang phút sau để chống spam.`,
    );
  }
  checks.push("Tốc độ gửi lệnh trong giới hạn");

  // (7) Giới hạn lỗ ngày.
  if (ctx.dailyLossUsed >= ctx.dailyLossLimit) {
    return reject(
      "DAILY_LOSS_LIMIT",
      "Đã chạm giới hạn lỗ ngày — chỉ được đóng vị thế, không mở lệnh mới tới hết ngày.",
    );
  }
  checks.push("Lỗ trong ngày chưa chạm giới hạn");

  // (7b) Chưa có SL (ATR chưa đủ dữ liệu để gợi ý) — KHÔNG reject hẳn:
  // hộp xác nhận bắt người dùng nhập SL tay hoặc hủy; sau khi nhập SL
  // thì chạy lại checkRisk đầy đủ trước khi chuyển SENDING (GD8).
  if (intent.stopLoss === null) {
    return {
      outcome: "needs-sl",
      reason:
        "Chưa có Stop Loss gợi ý (ATR chưa đủ dữ liệu) — nhập Stop Loss tay " +
        "trong hộp xác nhận hoặc hủy lệnh.",
    };
  }

  // (8) Position sizing. maxLot của policy (nếu khác null) lấy min với
  // volumeMax của broker: truyền spec với volumeMax hiệu dụng để calcLot
  // tự REJECT khi lot thô vượt ngưỡng (không clamp — xem position-sizing.ts).
  const effectiveMaxLot =
    ctx.policy.maxLot !== null
      ? Math.min(ctx.policy.maxLot, ctx.symbolSpec.volumeMax)
      : ctx.symbolSpec.volumeMax;
  const effectiveSpec: SymbolSpec =
    effectiveMaxLot === ctx.symbolSpec.volumeMax
      ? ctx.symbolSpec
      : { ...ctx.symbolSpec, volumeMax: effectiveMaxLot };
  const sizing = calcLot({
    equity: ctx.equity,
    riskPct: ctx.policy.riskPct,
    entryPrice: intent.entryPrice,
    stopLoss: intent.stopLoss,
    spec: effectiveSpec,
    side: intent.side,
  });
  if (!sizing.ok) {
    if (sizing.code === "LOT_ABOVE_MAX" && ctx.policy.maxLot !== null) {
      return reject(
        "LOT_ABOVE_MAX",
        `Lot tính được vượt giới hạn lot tối đa ${effectiveMaxLot} ` +
          `(theo RiskPolicy / broker). Hãy giảm % risk hoặc nới Stop Loss.`,
      );
    }
    return reject(sizing.code, sizing.reason);
  }
  checks.push(`Lot ${sizing.lot} nằm trong giới hạn broker`);

  // (9) PASS — trả lot + riskAmount để hiện trong hộp xác nhận.
  return { outcome: "allowed", lot: sizing.lot, riskAmount: sizing.riskAmount, checks };
}
