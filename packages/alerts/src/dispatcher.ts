/**
 * Notification Dispatcher — Giai đoạn 4 (doc §5, FR-15, TC-08, TC-09).
 *
 * Nhận AlertEvent + AlertRule từ Rule & Alert Engine, gửi qua các kênh
 * trong rule.channels (popup / sound / toast / telegram), chống spam
 * bằng cooldown theo rule + stage, và ghi nhật ký kênh đã gửi thật qua
 * AlertLog (nhóm B, packages/alerts/src/log.ts).
 *
 * Text Telegram/toast theo mẫu R5 2026-12-11 (vi+en): rule giá-ngưỡng
 * ghi rõ hướng + ngưỡng + giá hiện tại + khoảng cách; giai đoạn kèm ý
 * nghĩa; số/thời gian đã định dạng. Ngôn ngữ lấy tại thời điểm gửi qua
 * DispatcherOptions.language (mặc định "vi").
 */

import {
  alertDirectionPhrase,
  formatAlertDistance,
  formatAlertDistancePct,
  formatAlertPrice,
  formatAlertRr,
  formatAlertScore,
  formatAlertThreshold,
  formatAlertTime,
  priceThresholdCondition,
  type AlertTextLanguage,
} from "./alert-text-format.js";
import type { AlertLog } from "./log.js";
import type { TelegramChannel } from "./telegram.js";
import type { AlertChannel, AlertEvent, AlertEventStage, AlertRule } from "./types.js";

export interface ChannelSenders {
  popup?: (e: AlertEvent) => void | Promise<void>;
  sound?: (e: AlertEvent) => void | Promise<void>;
  toast?: (e: AlertEvent) => void | Promise<void>;
  telegram?: TelegramChannel;
}

export interface DispatcherOptions {
  senders: ChannelSenders;
  /** Cooldown (ms) cho cùng ruleId + stage. Mặc định 60.000 ms (TC-08). */
  cooldownMs?: number;
  /** Nhật ký cảnh báo (nhóm B). Có thì ghi kênh đã gửi thật sau mỗi lần dispatch. */
  log?: AlertLog;
  /** Đồng hồ (mặc định Date.now). Truyền vào để test xác định. */
  now?: () => number;
  /**
   * Ngôn ngữ app tại thời điểm gửi (mẫu R5 §6) — ngôn ngữ có thể đổi
   * trong phiên nên là getter, không phải giá trị cố định. Mặc định "vi".
   */
  language?: () => AlertTextLanguage;
  /**
   * Callback tùy chọn khi kênh Telegram gửi lỗi (send trả ok:false) —
   * dùng để ghi diagnostic, không chặn kênh khác. Chỉ gọi cho Telegram;
   * các kênh khác giữ nguyên (lỗi thì chỉ bỏ qua, không gọi callback).
   */
  onChannelError?: (channel: AlertChannel, info: { retryable: boolean }) => void;
}

/** Cooldown mặc định: 60 giây cho cùng rule + stage (TC-08). */
export const DEFAULT_DISPATCH_COOLDOWN_MS = 60_000;

/** Dòng bắt buộc cuối mọi thông báo tiếng Việt (doc §8). */
export const INVESTMENT_ADVICE_DISCLAIMER = "Không phải khuyến nghị đầu tư.";

/** Bảng chuỗi text cảnh báo vi/en (packages/alerts không import i18n desktop). */
interface AlertTextStrings {
  stageTag: Record<AlertEventStage, string>;
  conditionTitle: string;
  symbol: string;
  threshold: string;
  currentPrice: string;
  aboveThreshold: string;
  belowThreshold: string;
  atThreshold: string;
  meaningBuy: string;
  meaningSell: string;
  meaningTouch: string;
  stagePre: (remainingSec: number | null) => string;
  stageConfirm: string;
  stageCancel: string;
  leadCut: (timeframe: string, eff: number) => string;
  projected: string;
  time: string;
  disclaimer: string;
  decisionPre: (side: string, remainingSec: number | null) => string;
  decisionConfirm: (side: string) => string;
  decisionCancel: (side: string, reason: string | null) => string;
  decisionCancelNote: string;
  score: (side: string, score: string) => string;
  tradePlan: string;
  entry: string;
  stopLoss: string;
  takeProfit: string;
  scoreNote: string;
}

const STRINGS: Record<AlertTextLanguage, AlertTextStrings> = {
  vi: {
    stageTag: { PRE: "SỚM", CONFIRM: "XÁC NHẬN", CANCEL: "HỦY" },
    conditionTitle: "Cảnh báo điều kiện",
    symbol: "Mã",
    threshold: "Ngưỡng",
    currentPrice: "Giá hiện tại",
    aboveThreshold: "Cao hơn ngưỡng",
    belowThreshold: "Thấp hơn ngưỡng",
    atThreshold: "Đúng ngưỡng",
    meaningBuy:
      "Ý nghĩa: theo điều kiện bạn tự đặt, đây là điểm mua (hướng tăng khi giá ở trên ngưỡng) — GoldPulse không đánh giá giá này có tốt hay không. Đây là cảnh báo điều kiện của bạn, không phải thiết lập đạt chuẩn của Decision Engine.",
    meaningSell:
      "Ý nghĩa: theo điều kiện bạn tự đặt, đây là điểm bán (hướng giảm khi giá ở dưới ngưỡng) — GoldPulse không đánh giá giá đã chững lại hay chưa. Đây là cảnh báo điều kiện của bạn, không phải thiết lập đạt chuẩn của Decision Engine.",
    meaningTouch:
      "Ý nghĩa: cảnh báo khi giá chạm đúng ngưỡng bạn đặt. Đây là cảnh báo điều kiện của bạn, không phải thiết lập đạt chuẩn của Decision Engine.",
    stagePre: (remainingSec) =>
      remainingSec === null
        ? "Giai đoạn: Sớm — điều kiện đang đúng trong nến; chờ nến đóng để xác nhận"
        : `Giai đoạn: Sớm — điều kiện đang đúng trong nến, còn ${remainingSec} giây tới khi nến đóng; chờ nến đóng để xác nhận`,
    stageConfirm: "Giai đoạn: Xác nhận — nến đã đóng, điều kiện vẫn đúng",
    stageCancel: "Giai đoạn: Đã hủy — nến đã đóng, điều kiện không còn đúng",
    leadCut: (timeframe, eff) => `Khung ${timeframe} chỉ báo trước tối đa ${eff} giây`,
    projected: "Dự phóng — độ tin cậy thấp",
    time: "Thời gian",
    disclaimer: INVESTMENT_ADVICE_DISCLAIMER,
    decisionPre: (side, remainingSec) =>
      `Thiết lập ${side} đạt chuẩn — Ứng viên, chờ xác nhận (PRE)` +
      (remainingSec === null ? "" : ` — còn ${remainingSec} giây tới khi nến đóng`),
    decisionConfirm: (side) => `Thiết lập ${side} đạt chuẩn — Đã xác nhận`,
    decisionCancel: (side, reason) =>
      reason === null ? `Thiết lập ${side} đã hủy` : `Thiết lập ${side} đã hủy — ${reason}`,
    decisionCancelNote:
      "Hủy không có nghĩa là bạn đã thua một lệnh. Nghĩa là thiết lập này không còn đủ điều kiện.",
    score: (side, score) => `Điểm ${side} ${score}/100`,
    tradePlan: "Kế hoạch giao dịch:",
    entry: "Vào lệnh",
    stopLoss: "Cắt lỗ",
    takeProfit: "Chốt lời",
    scoreNote:
      "Điểm số là mức độ đồng thuận của tín hiệu, không phải xác suất thắng. Điểm được chuẩn hóa trên các nhóm có dữ liệu — xem chi tiết điểm.",
  },
  en: {
    stageTag: { PRE: "PRE", CONFIRM: "CONFIRMED", CANCEL: "CANCELLED" },
    conditionTitle: "Condition alert",
    symbol: "Symbol",
    threshold: "Threshold",
    currentPrice: "Current price",
    aboveThreshold: "Above threshold",
    belowThreshold: "Below threshold",
    atThreshold: "At threshold",
    meaningBuy:
      "Meaning: under the condition you set, this is a buy point (up direction while price is above the threshold) — GoldPulse does not judge whether this price is a good one. This is your condition alert, not a qualified Decision Engine setup.",
    meaningSell:
      "Meaning: under the condition you set, this is a sell point (down direction while price is below the threshold) — GoldPulse does not judge whether price has stalled. This is your condition alert, not a qualified Decision Engine setup.",
    meaningTouch:
      "Meaning: an alert when price touches exactly the threshold you set. This is your condition alert, not a qualified Decision Engine setup.",
    stagePre: (remainingSec) =>
      remainingSec === null
        ? "Stage: Pre — condition holds inside the candle; waiting for the close to confirm"
        : `Stage: Pre — condition holds inside the candle, ${remainingSec}s to candle close; waiting for the close to confirm`,
    stageConfirm: "Stage: Confirmed — candle closed, condition still holds",
    stageCancel: "Stage: Cancelled — candle closed, condition no longer holds",
    leadCut: (timeframe, eff) => `The ${timeframe} timeframe can warn at most ${eff}s ahead`,
    projected: "Projected — low confidence",
    time: "Time",
    disclaimer: "Not investment advice.",
    decisionPre: (side, remainingSec) =>
      `Qualified ${side} setup — Candidate, waiting for confirmation (PRE)` +
      (remainingSec === null ? "" : ` — ${remainingSec}s to candle close`),
    decisionConfirm: (side) => `Qualified ${side} setup — Confirmed`,
    decisionCancel: (side, reason) =>
      reason === null ? `${side} setup cancelled` : `${side} setup cancelled — ${reason}`,
    decisionCancelNote:
      "Cancelled does not mean you lost a trade. It means this setup no longer qualifies.",
    score: (side, score) => `${side} score ${score}/100`,
    tradePlan: "Trade plan:",
    entry: "Entry",
    stopLoss: "Stop loss",
    takeProfit: "Take profit",
    scoreNote:
      "The score is signal agreement, not a win probability. It is normalized over the groups with data — see score details.",
  },
};

export class NotificationDispatcher {
  private readonly senders: ChannelSenders;
  private readonly cooldownMs: number;
  private readonly log: AlertLog | undefined;
  private readonly now: () => number;
  private readonly language: () => AlertTextLanguage;
  private readonly onChannelError:
    ((channel: AlertChannel, info: { retryable: boolean }) => void) | undefined;
  /** Lần gửi gần nhất theo "ruleId:stage" (epoch ms). */
  private readonly lastSentByKey = new Map<string, number>();

  constructor(opts: DispatcherOptions) {
    this.senders = opts.senders;
    this.cooldownMs = opts.cooldownMs ?? DEFAULT_DISPATCH_COOLDOWN_MS;
    this.log = opts.log;
    this.now = opts.now ?? Date.now;
    this.language = opts.language ?? (() => "vi");
    this.onChannelError = opts.onChannelError;
  }

  /**
   * Soạn nội dung thông báo theo ngôn ngữ app tại thời điểm gọi
   * (mẫu R5 2026-12-11). MỌI text bắt buộc kết thúc bằng dòng
   * disclaimer đúng ngôn ngữ.
   *
   * 2 nhánh theo event.kind (thiếu kind thì mặc định "condition"):
   * - condition: rule giá-ngưỡng (1 điều kiện price vs số) ghi hướng +
   *   ngưỡng + khoảng cách; điều kiện chung giữ tên rule. KHÔNG chữ
   *   MUA/BÁN/BUY/SELL (D-51).
   * - decision: "Thiết lập MUA/BÁN đạt chuẩn" + điểm + Trade Plan.
   */
  formatText(event: AlertEvent, rule: AlertRule): string {
    const lang = this.language();
    const kind = event.kind ?? "condition";
    return kind === "decision"
      ? this.formatDecisionText(event, rule, lang)
      : this.formatConditionText(event, rule, lang);
  }

  /** Dòng giai đoạn kèm ý nghĩa (mẫu R5 §1.3); PRE gộp "còn N giây". */
  private stageLine(event: AlertEvent, s: AlertTextStrings): string {
    if (event.stage === "PRE") {
      const remaining = event.payload?.["remainingSec"];
      return s.stagePre(typeof remaining === "number" ? Math.round(remaining) : null);
    }
    return event.stage === "CONFIRM" ? s.stageConfirm : s.stageCancel;
  }

  /** Hai dòng phụ PRE/dự phóng (mẫu R5 §1.3), giữ nguyên điều kiện hiện. */
  private conditionExtraLines(event: AlertEvent, rule: AlertRule, s: AlertTextStrings): string[] {
    const lines: string[] = [];
    if (event.stage === "PRE") {
      // Dòng cắt lead chỉ khi eff < requested (payload PRE mới có 2 số này).
      const eff = event.payload?.["effectiveLeadTimeSec"];
      const req = event.payload?.["requestedLeadTimeSec"];
      if (typeof eff === "number" && typeof req === "number" && eff < req) {
        lines.push(s.leadCut(rule.timeframe, eff));
      }
    }
    if (event.payload?.["projected"] === true) {
      lines.push(s.projected);
    }
    return lines;
  }

  /** Nhánh "Cảnh báo điều kiện" — mẫu R5 §1 (giá-ngưỡng) / §2 (chung). */
  private formatConditionText(event: AlertEvent, rule: AlertRule, lang: AlertTextLanguage): string {
    const s = STRINGS[lang];
    const stageTag = s.stageTag[event.stage];
    const priceThreshold = priceThresholdCondition(rule);

    const lines: string[] = [];
    if (priceThreshold !== null) {
      // Rule giá-ngưỡng: tiêu đề mang hậu tố hướng theo toán tử (§1.1),
      // thêm dòng Ngưỡng + khoảng cách giá-ngưỡng (§1.2).
      const { op, threshold } = priceThreshold;
      const diff = event.price - threshold;
      const distance = formatAlertDistance(diff, event.price, lang);
      const pct = formatAlertDistancePct(diff, threshold, lang);
      const distancePart = pct === null ? distance : `${distance} (${pct})`;
      const distanceLabel =
        diff > 0 ? s.aboveThreshold : diff < 0 ? s.belowThreshold : s.atThreshold;
      lines.push(`[${stageTag}] ${rule.name} — ${alertDirectionPhrase(op, lang)}`);
      lines.push(`${s.symbol}: ${rule.symbol} (${rule.timeframe})`);
      lines.push(`${s.threshold}: ${formatAlertThreshold(threshold, lang)}`);
      lines.push(`${s.currentPrice}: ${formatAlertPrice(event.price, lang)}`);
      lines.push(`${distanceLabel}: ${distancePart}`);
      // Dòng giải thích hướng theo toán tử (R5 §8.2, Founder 12/12):
      // khung theo điều kiện người dùng tự đặt, không hô lệnh mua/bán.
      lines.push(
        op === ">=" || op === ">" || op === "crossAbove"
          ? s.meaningBuy
          : op === "<=" || op === "<" || op === "crossBelow"
            ? s.meaningSell
            : s.meaningTouch,
      );
    } else {
      // Điều kiện chung: formatter không có giá trị toán hạng nên không
      // tính khoảng cách chỉ báo (giới hạn dữ liệu R5 §2, không bịa).
      lines.push(`[${stageTag}] ${s.conditionTitle} — ${rule.name}`);
      lines.push(`${s.symbol}: ${rule.symbol} (${rule.timeframe})`);
      lines.push(`${s.currentPrice}: ${formatAlertPrice(event.price, lang)}`);
    }
    lines.push(this.stageLine(event, s));
    lines.push(...this.conditionExtraLines(event, rule, s));
    lines.push(`${s.time}: ${formatAlertTime(event.firedAt, lang)}`);
    lines.push(s.disclaimer);
    return lines.join("\n");
  }

  /**
   * Nhánh "Thiết lập MUA/BÁN đạt chuẩn" — mẫu R5 §3: giữ cấu trúc,
   * định dạng số, bản EN đầy đủ. Payload dạng phẳng: buyScore? /
   * sellScore? / tradeEntry? / tradeSl? / tradeTp? / tradeRr? (số),
   * cancelReason? (chuỗi), explanation? (dòng giải thích F4, chỉ ở
   * PRE/CONFIRM — payload hiện tiếng Việt, bản EN giữ nguyên dòng đó,
   * không tự dịch trong formatter). Trường nào thiếu thì bỏ dòng đó,
   * không bịa số.
   */
  private formatDecisionText(event: AlertEvent, rule: AlertRule, lang: AlertTextLanguage): string {
    const s = STRINGS[lang];
    const sideWord = lang === "vi" ? (rule.side === "BUY" ? "MUA" : "BÁN") : rule.side;
    const p = event.payload ?? {};
    const lines: string[] = [];

    if (event.stage === "PRE") {
      const remaining = p["remainingSec"];
      lines.push(
        s.decisionPre(sideWord, typeof remaining === "number" ? Math.round(remaining) : null),
      );
    } else if (event.stage === "CONFIRM") {
      lines.push(s.decisionConfirm(sideWord));
    } else {
      const reason =
        typeof p["cancelReason"] === "string" && p["cancelReason"].trim() !== ""
          ? p["cancelReason"]
          : null;
      lines.push(s.decisionCancel(sideWord, reason));
    }
    lines.push(`${s.symbol}: ${rule.symbol} (${rule.timeframe})`);
    lines.push(`${s.currentPrice}: ${formatAlertPrice(event.price, lang)}`);

    if (event.stage === "CANCEL") {
      // Không bịa mã lý do: CANCEL của tín hiệu quyết định mang mã lý do
      // trong payload; mã SCORE_DROP/GATE_DATA/RR_FAILED/MTF_CONFLICT
      // không áp cho cảnh báo điều kiện.
      lines.push(s.decisionCancelNote);
    } else {
      const scoreKey = rule.side === "BUY" ? "buyScore" : "sellScore";
      const score = p[scoreKey];
      if (typeof score === "number") {
        lines.push(s.score(sideWord, formatAlertScore(score, lang)));
      }
      // F4: dòng giải thích một câu, ngay dưới điểm số.
      const explanation = p["explanation"];
      if (typeof explanation === "string" && explanation.trim() !== "") {
        lines.push(explanation);
      }
      const entry = p["tradeEntry"];
      const sl = p["tradeSl"];
      const tp = p["tradeTp"];
      const rr = p["tradeRr"];
      if (
        typeof entry === "number" ||
        typeof sl === "number" ||
        typeof tp === "number" ||
        typeof rr === "number"
      ) {
        lines.push(s.tradePlan);
        if (typeof entry === "number") lines.push(`${s.entry}: ${formatAlertPrice(entry, lang)}`);
        if (typeof sl === "number") lines.push(`${s.stopLoss}: ${formatAlertPrice(sl, lang)}`);
        if (typeof tp === "number") lines.push(`${s.takeProfit}: ${formatAlertPrice(tp, lang)}`);
        if (typeof rr === "number") lines.push(`R:R: ${formatAlertRr(rr, lang)}`);
      }
      // Dòng phụ cố định dưới điểm số.
      if (typeof score === "number") {
        lines.push(s.scoreNote);
      }
    }
    lines.push(`${s.time}: ${formatAlertTime(event.firedAt, lang)}`);
    lines.push(s.disclaimer);
    return lines.join("\n");
  }

  /**
   * Gửi event qua các kênh trong rule.channels, trả về danh sách kênh đã
   * gửi THÀNH CÔNG thật (theo đúng thứ tự rule.channels).
   *
   * - Kênh không có sender (vd. telegram chưa cấu hình) bị bỏ qua, không
   *   tính là delivered, không chặn kênh khác.
   * - Lỗi ở một kênh không chặn kênh khác (gom lỗi, vẫn trả các kênh đã gửi được).
   * - Cooldown: cùng ruleId + cùng stage trong cooldownMs thì chỉ gửi lần
   *   đầu; lần sau bỏ qua và trả []. PRE và CONFIRM không chặn nhau
   *   (cooldown tính riêng theo stage).
   * - Sau khi gửi, ghi log.markDelivered(event.id, delivered) nếu có log,
   *   và cập nhật event.deliveredChannels.
   */
  async dispatch(event: AlertEvent, rule: AlertRule): Promise<AlertChannel[]> {
    const key = `${event.ruleId}:${event.stage}`;
    const nowMs = this.now();
    const last = this.lastSentByKey.get(key);
    if (last !== undefined && nowMs - last < this.cooldownMs) {
      return [];
    }
    // Ghi mốc cooldown ngay khi bắt đầu gửi lần đầu (kể cả khi một kênh
    // lỗi — TelegramChannel đã tự retry bên trong; tránh spam khi tín
    // hiệu lặp liên tục).
    this.lastSentByKey.set(key, nowMs);

    const text = this.formatText(event, rule);
    const delivered: AlertChannel[] = [];

    for (const channel of rule.channels) {
      try {
        if (channel === "telegram") {
          const telegram = this.senders.telegram;
          if (telegram === undefined) continue;
          const result = await telegram.send(text);
          if (result.ok) {
            delivered.push(channel);
          } else {
            // Telegram gửi lỗi (vd. preflight CORS bị chặn, hết retry):
            // báo cho engine ghi diagnostic, không tính là delivered.
            this.onChannelError?.(channel, { retryable: result.retryable });
          }
          continue;
        }
        const sender = this.senders[channel];
        if (sender === undefined) continue;
        await sender(event);
        delivered.push(channel);
      } catch {
        // Lỗi một kênh không chặn kênh khác; kênh lỗi không tính là delivered.
        continue;
      }
    }

    event.deliveredChannels = delivered;
    if (this.log !== undefined) {
      try {
        await this.log.markDelivered(event.id, delivered);
      } catch {
        // Ghi log không được làm hỏng luồng cảnh báo.
      }
    }
    return delivered;
  }
}
