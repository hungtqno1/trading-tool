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
  /** Lần gửi gần nhất theo "ruleId:stage" (epoch ms). */
  private readonly lastSentByKey = new Map<string, number>();

  constructor(opts: DispatcherOptions) {
    this.senders = opts.senders;
    this.cooldownMs = opts.cooldownMs ?? DEFAULT_DISPATCH_COOLDOWN_MS;
    this.log = opts.log;
    this.now = opts.now ?? Date.now;
  }

  /**
   * Soạn nội dung thông báo tiếng Việt.
   * MỌI text bắt buộc kết thúc bằng dòng "Không phải khuyến nghị đầu tư."
   */
  formatText(event: AlertEvent, rule: AlertRule): string {
    const side = rule.side === "BUY" ? "MUA" : "BÁN";
    const stageLabel = STAGE_LABEL[event.stage];
    const stageTag = STAGE_TAG[event.stage];
    const when = TIME_FORMAT.format(new Date(event.firedAt));

    const lines: string[] = [
      `[${stageTag}] ${rule.symbol} ${rule.timeframe} — ${side}`,
      `Giai đoạn: ${stageLabel}`,
      `Quy tắc: ${rule.name} (${rule.id})`,
      `Giá: ${String(event.price)}`,
      `Thời gian: ${when}`,
    ];
    if (event.payload?.["projected"] === true) {
      lines.push("Dự phóng — độ tin cậy thấp");
    }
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
          if (result.ok) delivered.push(channel);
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
