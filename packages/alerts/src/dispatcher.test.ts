/**
 * Test NotificationDispatcher — TC-08 (cooldown), gửi đủ 4 kênh,
 * một kênh lỗi không chặn kênh khác, formatText + disclaimer,
 * telegram chưa cấu hình bị bỏ qua.
 */
import { describe, expect, it } from "vitest";
import { NotificationDispatcher } from "./dispatcher.js";
import { AlertLog } from "./log.js";
import { TelegramChannel } from "./telegram.js";
import type { AlertChannel, AlertEvent, AlertRule } from "./types.js";

function makeRule(channels: AlertChannel[]): AlertRule {
  return {
    id: "alr_001",
    name: "Cảnh báo mẫu",
    enabled: true,
    symbol: "XAUUSD",
    timeframe: "M9",
    side: "BUY",
    leadTimeSec: 60,
    stabilitySec: 3,
    logic: "AND",
    conditions: [],
    channels,
    cooldownBars: 1,
  };
}

function makeEvent(stage: AlertEvent["stage"], id = "evt-1"): AlertEvent {
  return {
    id,
    ruleId: "alr_001",
    stage,
    barTs: 1_700_000_000_000,
    firedAt: 1_700_000_000_000,
    price: 3669.13,
    deliveredChannels: [],
  };
}

function okTelegram(): TelegramChannel {
  return new TelegramChannel({
    store: { getCredentials: async () => ({ botToken: "tok", chatId: "chat" }) },
    fetchImpl: (async () =>
      new Response(JSON.stringify({ ok: true }), { status: 200 })) as typeof fetch,
    baseDelayMs: 1,
  });
}

/** Telegram chua cau hinh (store tra null) + dem so lan goi mang. */
function unconfiguredTelegram(): { ch: TelegramChannel; calls: () => number } {
  let calls = 0;
  const fetchImpl = (async () => {
    calls += 1;
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;
  const ch = new TelegramChannel({
    store: { getCredentials: async () => null },
    fetchImpl,
    baseDelayMs: 1,
  });
  return { ch, calls: () => calls };
}

/**
 * Nhat ky THAT (AlertLog) thay cho fake chi co markDelivered (tich hop
 * GD4): DispatcherOptions.log kieu AlertLog nen fake thieu add/list/toJSON
 * lam hong tsc. Event "evt-1" duoc ghi truoc de markDelivered() tim thay
 * va ghi dung kenh da gui that; test doc lai qua log.list().
 */
function makeLogWithEvent(): AlertLog {
  const log = new AlertLog();
  log.add(makeEvent("PRE"));
  return log;
}

describe("NotificationDispatcher", () => {
  it("gửi đủ 4 kênh, trả đúng danh sách delivered, ghi log", async () => {
    const seen: AlertChannel[] = [];
    const log = makeLogWithEvent();
    const d = new NotificationDispatcher({
      senders: {
        popup: () => void seen.push("popup"),
        sound: () => void seen.push("sound"),
        toast: () => void seen.push("toast"),
        telegram: okTelegram(),
      },
      log,
    });
    const event = makeEvent("PRE");
    const delivered = await d.dispatch(event, makeRule(["popup", "sound", "toast", "telegram"]));
    expect(delivered).toEqual(["popup", "sound", "toast", "telegram"]);
    expect(seen).toEqual(["popup", "sound", "toast"]);
    expect(event.deliveredChannels).toEqual(delivered);
    expect(log.list()[0]?.deliveredChannels).toEqual(["popup", "sound", "toast", "telegram"]);
  });

  it("TC-08: 2 tín hiệu cùng rule + stage trong cooldown → chỉ gửi 1", async () => {
    let nowMs = 1_700_000_000_000;
    const calls: string[] = [];
    const d = new NotificationDispatcher({
      senders: { popup: () => void calls.push("popup") },
      cooldownMs: 60_000,
      now: () => nowMs,
    });
    const rule = makeRule(["popup"]);
    expect(await d.dispatch(makeEvent("PRE", "evt-1"), rule)).toEqual(["popup"]);
    expect(await d.dispatch(makeEvent("PRE", "evt-2"), rule)).toEqual([]);
    expect(calls).toHaveLength(1);
    // Stage khác không bị chặn bởi cooldown của PRE.
    expect(await d.dispatch(makeEvent("CONFIRM", "evt-3"), rule)).toEqual(["popup"]);
    expect(calls).toHaveLength(2);
    // Hết cooldown → gửi lại được.
    nowMs += 60_001;
    expect(await d.dispatch(makeEvent("PRE", "evt-4"), rule)).toEqual(["popup"]);
    expect(calls).toHaveLength(3);
  });

  it("một kênh lỗi không chặn kênh khác; kênh lỗi không tính là delivered", async () => {
    const log = makeLogWithEvent();
    const d = new NotificationDispatcher({
      senders: {
        popup: () => {
          throw new Error("popup failed");
        },
        sound: () => undefined,
        toast: () => undefined,
      },
      log,
    });
    const delivered = await d.dispatch(makeEvent("CONFIRM"), makeRule(["popup", "sound", "toast"]));
    expect(delivered).toEqual(["sound", "toast"]);
    expect(log.list()[0]?.deliveredChannels).toEqual(["sound", "toast"]);
  });

  it("kênh trong rule nhưng không có sender thì bị bỏ qua", async () => {
    const d = new NotificationDispatcher({ senders: { popup: () => undefined } });
    const delivered = await d.dispatch(makeEvent("PRE"), makeRule(["popup", "toast", "telegram"]));
    expect(delivered).toEqual(["popup"]);
  });

  it("telegram chưa cấu hình → bị bỏ qua, không tính là delivered, không gọi mạng", async () => {
    const log = makeLogWithEvent();
    const { ch: telegram, calls } = unconfiguredTelegram();
    const d = new NotificationDispatcher({
      senders: { popup: () => undefined, telegram },
      log,
    });
    const delivered = await d.dispatch(makeEvent("PRE"), makeRule(["popup", "telegram"]));
    expect(delivered).toEqual(["popup"]);
    expect(log.list()[0]?.deliveredChannels).toEqual(["popup"]);
    expect(calls()).toBe(0);
  });

  it("telegram 401 → không delivered, các kênh khác vẫn gửi", async () => {
    const telegram = new TelegramChannel({
      store: { getCredentials: async () => ({ botToken: "bad", chatId: "chat" }) },
      fetchImpl: (async () =>
        new Response(JSON.stringify({ ok: false, error_code: 401 }), {
          status: 401,
        })) as typeof fetch,
      baseDelayMs: 1,
    });
    const d = new NotificationDispatcher({
      senders: { toast: () => undefined, telegram },
    });
    const delivered = await d.dispatch(makeEvent("CONFIRM"), makeRule(["toast", "telegram"]));
    expect(delivered).toEqual(["toast"]);
  });

  it("formatText: đủ mã, hướng, giá, giai đoạn, tên rule, thời gian; kết thúc bằng disclaimer", () => {
    const d = new NotificationDispatcher({ senders: {} });
    const text = d.formatText(makeEvent("PRE"), makeRule(["popup"]));
    expect(text).toContain("XAUUSD");
    expect(text).toContain("M9");
    expect(text).toContain("MUA");
    expect(text).toContain("3669.13");
    expect(text).toContain("Sớm");
    expect(text).toContain("Cảnh báo mẫu");
    expect(text).toContain("alr_001");
    expect(text.trimEnd().endsWith("Không phải khuyến nghị đầu tư.")).toBe(true);
    expect(text).not.toContain("Dự phóng");

    const confirmText = d.formatText(makeEvent("CONFIRM"), makeRule(["popup"]));
    expect(confirmText).toContain("Xác nhận");
    const cancelText = d.formatText(makeEvent("CANCEL"), makeRule(["popup"]));
    expect(cancelText).toContain("Đã hủy");
  });

  it("formatText: SELL → BÁN; payload.projected → nhãn dự phóng", () => {
    const d = new NotificationDispatcher({ senders: {} });
    const rule = { ...makeRule(["popup"]), side: "SELL" as const };
    const event = makeEvent("PRE");
    event.payload = { projected: true };
    const text = d.formatText(event, rule);
    expect(text).toContain("BÁN");
    expect(text).toContain("Dự phóng — độ tin cậy thấp");
    expect(text.trimEnd().endsWith("Không phải khuyến nghị đầu tư.")).toBe(true);
  });
});
