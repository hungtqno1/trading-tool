/**
 * Notification Dispatcher — Giai đoạn 4 (doc §5, FR-15, TC-08, TC-09).
 *
 * Nhận AlertEvent + AlertRule từ Rule & Alert Engine, gửi qua các kênh
 * trong rule.channels (popup / sound / toast / telegram), chống spam
 * bằng cooldown theo rule + stage, và ghi nhật ký kênh đã gửi thật qua
 * AlertLog (nhóm B, packages/alerts/src/log.ts).
 */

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
   * Callback tùy chọn khi kênh Telegram gửi lỗi (send trả ok:false) —
   * dùng để ghi diagnostic, không chặn kênh khác. Chỉ gọi cho Telegram;
   * các kênh khác giữ nguyên (lỗi thì chỉ bỏ qua, không gọi callback).
   */
  onChannelError?: (channel: AlertChannel, info: { retryable: boolean }) => void;
}

/** Cooldown mặc định: 60 giây cho cùng rule + stage (TC-08). */
export const DEFAULT_DISPATCH_COOLDOWN_MS = 60_000;

/** Dòng bắt buộc cuối mọi thông báo (doc §8). */
export const INVESTMENT_ADVICE_DISCLAIMER = "Không phải khuyến nghị đầu tư.";

const STAGE_LABEL: Record<AlertEventStage, string> = {
  PRE: "Sớm",
  CONFIRM: "Xác nhận",
  CANCEL: "Đã hủy",
};

const STAGE_TAG: Record<AlertEventStage, string> = {
  PRE: "SỚM",
  CONFIRM: "XÁC NHẬN",
  CANCEL: "HỦY",
};

const TIME_FORMAT = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

export class NotificationDispatcher {
  private readonly senders: ChannelSenders;
  private readonly cooldownMs: number;
  private readonly log: AlertLog | undefined;
  private readonly now: () => number;
  private readonly onChannelError:
    ((channel: AlertChannel, info: { retryable: boolean }) => void) | undefined;
  /** Lần gửi gần nhất theo "ruleId:stage" (epoch ms). */
  private readonly lastSentByKey = new Map<string, number>();

  constructor(opts: DispatcherOptions) {
    this.senders = opts.senders;
    this.cooldownMs = opts.cooldownMs ?? DEFAULT_DISPATCH_COOLDOWN_MS;
    this.log = opts.log;
    this.now = opts.now ?? Date.now;
    this.onChannelError = opts.onChannelError;
  }

  /**
   * Soạn nội dung thông báo tiếng Việt.
   * MỌI text bắt buộc kết thúc bằng dòng "Không phải khuyến nghị đầu tư."
   *
   * V11-4a §2 (D-51/D-52, R5 memo v1.2 §1.2): 2 nhánh theo event.kind
   * (thiếu kind thì mặc định "condition" — event cũ/test cũ vẫn chạy):
   * - condition: "Cảnh báo điều kiện" — KHÔNG chữ MUA/BÁN/BUY/SELL;
   *   PRE ghi "còn N giây" + dòng cắt lead khi eff < requested.
   * - decision: "Thiết lập MUA/BÁN đạt chuẩn" + điểm + Trade Plan —
   *   CHỈ format (chưa có producer ở GD4a; V11-4b mới phát event này).
   */
  formatText(event: AlertEvent, rule: AlertRule): string {
    const kind = event.kind ?? "condition";
    return kind === "decision"
      ? this.formatDecisionText(event, rule)
      : this.formatConditionText(event, rule);
  }

  /** Nhánh "Cảnh báo điều kiện" — chạy thật ở V11-4a. */
  private formatConditionText(event: AlertEvent, rule: AlertRule): string {
    const stageLabel = STAGE_LABEL[event.stage];
    const stageTag = STAGE_TAG[event.stage];
    const when = TIME_FORMAT.format(new Date(event.firedAt));

    const lines: string[] = [
      `[${stageTag}] Cảnh báo điều kiện — ${rule.name}`,
      `Mã: ${rule.symbol} (${rule.timeframe})`,
      `Giá: ${String(event.price)}`,
    ];
    if (event.stage === "PRE") {
      // "còn N giây" chỉ ở PRE (n = Math.round(payload.remainingSec)).
      // Viet thuong dung chuoi trong thiet ke v1.2 §2 / §5.2 (TC-04b).
      const remaining = event.payload?.["remainingSec"];
      if (typeof remaining === "number") {
        lines.push(`còn ${Math.round(remaining)} giây`);
      }
      // Dòng cắt lead chỉ khi eff < requested (payload PRE mới có 2 số này).
      const eff = event.payload?.["effectiveLeadTimeSec"];
      const req = event.payload?.["requestedLeadTimeSec"];
      if (typeof eff === "number" && typeof req === "number" && eff < req) {
        lines.push(`Khung ${rule.timeframe} chỉ báo trước tối đa ${eff} giây`);
      }
    }
    lines.push(`Giai đoạn: ${stageLabel}`);
    lines.push(`Thời gian: ${when}`);
    if (event.payload?.["projected"] === true) {
      lines.push("Dự phóng — độ tin cậy thấp");
    }
    lines.push(INVESTMENT_ADVICE_DISCLAIMER);
    return lines.join("\n");
  }

  /**
   * Nhánh "Thiết lập MUA/BÁN đạt chuẩn" — format (D-52); producer là
   * Decision driver ở V11-4b (engine.ts). Payload dạng phẳng (vừa kiểu
   * Record<string, string | number | boolean> hiện có): buyScore? /
   * sellScore? / tradeEntry? / tradeSl? / tradeTp? / tradeRr? (số),
   * cancelReason? (chuỗi tiếng Việt), explanation? (chuỗi F4, §10.2 —
   * dòng giải thích một câu, chỉ ở PRE/CONFIRM). Trường nào thiếu thì
   * bỏ dòng đó, không bịa số.
   */
  private formatDecisionText(event: AlertEvent, rule: AlertRule): string {
    const sideWord = rule.side === "BUY" ? "MUA" : "BÁN";
    const when = TIME_FORMAT.format(new Date(event.firedAt));
    const p = event.payload ?? {};
    const lines: string[] = [];

    if (event.stage === "PRE") {
      // V11-4b (R5 §3.4): PRE ghi "còn N giây tới khi nến đóng" khi
      // payload co remainingSec (driver truyen timeToCloseMs/1000).
      const remaining = p["remainingSec"];
      const remainingPart =
        typeof remaining === "number"
          ? ` — còn ${Math.round(remaining)} giây tới khi nến đóng`
          : "";
      lines.push(`Thiết lập ${sideWord} đạt chuẩn — Ứng viên, chờ xác nhận (PRE)${remainingPart}`);
    } else if (event.stage === "CONFIRM") {
      lines.push(`Thiết lập ${sideWord} đạt chuẩn — Đã xác nhận`);
    } else {
      const reason =
        typeof p["cancelReason"] === "string" && p["cancelReason"].trim() !== ""
          ? p["cancelReason"]
          : null;
      lines.push(
        reason !== null
          ? `Thiết lập ${sideWord} đã hủy — ${reason}`
          : `Thiết lập ${sideWord} đã hủy`,
      );
    }
    lines.push(`Mã: ${rule.symbol} (${rule.timeframe})`);
    lines.push(`Giá: ${String(event.price)}`);

    if (event.stage === "CANCEL") {
      // Không bịa mã lý do: CANCEL của tín hiệu quyết định mang mã lý do
      // trong payload (V11-4b); mã SCORE_DROP/GATE_DATA/RR_FAILED/
      // MTF_CONFLICT không áp cho cảnh báo điều kiện.
      lines.push(
        "Hủy không có nghĩa là bạn đã thua một lệnh. Nghĩa là thiết lập này không còn đủ điều kiện.",
      );
    } else {
      const scoreKey = rule.side === "BUY" ? "buyScore" : "sellScore";
      const score = p[scoreKey];
      if (typeof score === "number") {
        lines.push(`Điểm ${sideWord} ${score}/100`);
      }
      // F4 (§10.2): dòng giải thích một câu, ngay dưới điểm số.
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
        lines.push("Kế hoạch giao dịch:");
        if (typeof entry === "number") lines.push(`Vào lệnh: ${entry}`);
        if (typeof sl === "number") lines.push(`Cắt lỗ: ${sl}`);
        if (typeof tp === "number") lines.push(`Chốt lời: ${tp}`);
        if (typeof rr === "number") lines.push(`R:R: ${rr}`);
      }
      // Dòng phụ cố định dưới điểm số (R5 memo v1.2 §1.2).
      if (typeof score === "number") {
        lines.push(
          "Điểm số là mức độ đồng thuận của tín hiệu, không phải xác suất thắng. Điểm được chuẩn hóa trên các nhóm có dữ liệu — xem chi tiết điểm.",
        );
      }
    }
    lines.push(`Thời gian: ${when}`);
    lines.push(INVESTMENT_ADVICE_DISCLAIMER);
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
