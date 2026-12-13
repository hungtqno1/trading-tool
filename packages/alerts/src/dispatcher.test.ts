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

  it("telegram lỗi mạng (fetch throw, CORS preflight bị chặn) → onChannelError 1 lần, retryable:true, không delivered", async () => {
    const telegram = new TelegramChannel({
      store: { getCredentials: async () => ({ botToken: "tok", chatId: "chat" }) },
      fetchImpl: (async () => {
        throw new TypeError("Failed to fetch");
      }) as typeof fetch,
      baseDelayMs: 1,
    });
    const errors: Array<{ channel: AlertChannel; retryable: boolean }> = [];
    const d = new NotificationDispatcher({
      senders: { toast: () => undefined, telegram },
      onChannelError: (channel, info) => {
        errors.push({ channel, retryable: info.retryable });
      },
    });
    const delivered = await d.dispatch(makeEvent("PRE"), makeRule(["toast", "telegram"]));
    expect(delivered).toEqual(["toast"]);
    expect(errors).toEqual([{ channel: "telegram", retryable: true }]);
  });

  it("telegram 401 → onChannelError 1 lần, retryable:false", async () => {
    const telegram = new TelegramChannel({
      store: { getCredentials: async () => ({ botToken: "bad", chatId: "chat" }) },
      fetchImpl: (async () =>
        new Response(JSON.stringify({ ok: false, error_code: 401 }), {
          status: 401,
        })) as typeof fetch,
      baseDelayMs: 1,
    });
    const errors: Array<{ channel: AlertChannel; retryable: boolean }> = [];
    const d = new NotificationDispatcher({
      senders: { telegram },
      onChannelError: (channel, info) => {
        errors.push({ channel, retryable: info.retryable });
      },
    });
    const delivered = await d.dispatch(makeEvent("CONFIRM"), makeRule(["telegram"]));
    expect(delivered).toEqual([]);
    expect(errors).toEqual([{ channel: "telegram", retryable: false }]);
  });

  it("telegram gửi ok → onChannelError KHÔNG gọi", async () => {
    let calls = 0;
    const d = new NotificationDispatcher({
      senders: { telegram: okTelegram() },
      onChannelError: () => {
        calls += 1;
      },
    });
    const delivered = await d.dispatch(makeEvent("PRE"), makeRule(["telegram"]));
    expect(delivered).toEqual(["telegram"]);
    expect(calls).toBe(0);
  });

  it("kênh khác lỗi (popup throw) → onChannelError KHÔNG gọi", async () => {
    let calls = 0;
    const d = new NotificationDispatcher({
      senders: {
        popup: () => {
          throw new Error("popup failed");
        },
        telegram: okTelegram(),
      },
      onChannelError: () => {
        calls += 1;
      },
    });
    const delivered = await d.dispatch(makeEvent("PRE"), makeRule(["popup", "telegram"]));
    expect(delivered).toEqual(["telegram"]);
    expect(calls).toBe(0);
  });

  it("formatText (condition, V11-4a): đủ mã, giá, giai đoạn, tên rule, thời gian; 'còn N giây' chỉ ở PRE; không MUA/BÁN; kết thúc bằng disclaimer", () => {
    const d = new NotificationDispatcher({ senders: {} });
    const rule = makeRule(["popup"]);
    const pre = makeEvent("PRE");
    pre.payload = { remainingSec: 37, requestedLeadTimeSec: 60, effectiveLeadTimeSec: 60 };
    const text = d.formatText(pre, rule);
    expect(text).toContain("[SỚM]");
    expect(text).toContain("Cảnh báo điều kiện");
    expect(text).toContain("XAUUSD");
    expect(text).toContain("M9");
    // Gia da dinh dang theo ngon ngu (mau R5 2026-12-11 §2/§5).
    expect(text).toContain("Giá hiện tại: 3.669,1");
    expect(text).toContain(
      "Giai đoạn: Sớm — điều kiện đang đúng trong nến, còn 37 giây tới khi nến đóng; chờ nến đóng để xác nhận",
    );
    expect(text).toContain("(giờ VN)");
    expect(text).toContain("Cảnh báo mẫu");
    // D-51: nhanh dieu kien KHONG dung MUA/BAN/BUY/SELL (ke ca SELL).
    expect(text).not.toMatch(/MUA|BÁN|BUY|SELL/);
    expect(text).not.toContain("Dự phóng");
    // eff == requested -> khong dong cat lead.
    expect(text).not.toContain("chỉ báo trước tối đa");
    expect(text.trimEnd().endsWith("Không phải khuyến nghị đầu tư.")).toBe(true);

    // CONFIRM: tag [XÁC NHẬN], khong "còn N giây".
    const confirmText = d.formatText(makeEvent("CONFIRM"), rule);
    expect(confirmText).toContain("[XÁC NHẬN]");
    expect(confirmText).not.toMatch(/còn \d+ giây/);
    // CANCEL: tag [HỦY], khong "còn N giây", khong bia ma ly do.
    const cancelText = d.formatText(makeEvent("CANCEL"), rule);
    expect(cancelText).toContain("[HỦY]");
    expect(cancelText).not.toMatch(/còn \d+ giây/);
    expect(cancelText).not.toMatch(/SCORE_DROP|GATE_DATA|RR_FAILED|MTF_CONFLICT/);
  });

  it("formatText (condition, V11-4a): eff < requested -> dong cat lead; SELL van khong BAN; payload.projected -> nhan du phong", () => {
    const d = new NotificationDispatcher({ senders: {} });
    const rule = { ...makeRule(["popup"]), side: "SELL" as const };
    const event = makeEvent("PRE");
    event.payload = {
      projected: true,
      remainingSec: 30,
      requestedLeadTimeSec: 60,
      effectiveLeadTimeSec: 30,
    };
    const text = d.formatText(event, rule);
    expect(text).toContain("Khung M9 chỉ báo trước tối đa 30 giây");
    expect(text).toContain("Dự phóng — độ tin cậy thấp");
    expect(text).not.toMatch(/MUA|BÁN|BUY|SELL/);
    expect(text.trimEnd().endsWith("Không phải khuyến nghị đầu tư.")).toBe(true);
  });

  it("formatText (decision, V11-4a D-52): mau R5 §1.2 — event gia, chua co producer", () => {
    const d = new NotificationDispatcher({ senders: {} });
    const rule = makeRule(["popup"]);
    const pre: AlertEvent = {
      ...makeEvent("PRE"),
      kind: "decision",
      payload: { buyScore: 78, tradeEntry: 3669.13, tradeSl: 3660, tradeTp: 3690, tradeRr: 2.4 },
    };
    const text = d.formatText(pre, rule);
    expect(text).toContain("Thiết lập MUA đạt chuẩn — Ứng viên, chờ xác nhận (PRE)");
    expect(text).toContain("Điểm MUA 78/100");
    expect(text).toContain("Điểm số là mức độ đồng thuận của tín hiệu, không phải xác suất thắng.");
    expect(text).toContain("Kế hoạch giao dịch:");
    // So da dinh dang theo ngon ngu (mau R5 2026-12-11 §3/§5).
    expect(text).toContain("Giá hiện tại: 3.669,1");
    expect(text).toContain("Vào lệnh: 3.669,1");
    expect(text).toContain("Cắt lỗ: 3.660,0");
    expect(text).toContain("Chốt lời: 3.690,0");
    expect(text).toContain("R:R: 2,4");
    expect(text).toContain("(giờ VN)");
    expect(text.trimEnd().endsWith("Không phải khuyến nghị đầu tư.")).toBe(true);

    const confirm: AlertEvent = {
      ...makeEvent("CONFIRM"),
      kind: "decision",
      payload: { buyScore: 82 },
    };
    expect(d.formatText(confirm, rule)).toContain("Thiết lập MUA đạt chuẩn — Đã xác nhận");
    // Thieu truong -> bo dong, khong bia so (khong co "Kế hoạch giao dịch:").
    expect(d.formatText(confirm, rule)).not.toContain("Kế hoạch giao dịch:");

    const cancel: AlertEvent = {
      ...makeEvent("CANCEL"),
      kind: "decision",
      payload: { cancelReason: "Điểm giảm dưới ngưỡng" },
    };
    const cancelText = d.formatText(cancel, rule);
    expect(cancelText).toContain("Thiết lập MUA đã hủy — Điểm giảm dưới ngưỡng");
    expect(cancelText).toContain(
      "Hủy không có nghĩa là bạn đã thua một lệnh. Nghĩa là thiết lập này không còn đủ điều kiện.",
    );
    // CANCEL khong ma ly do -> khong bia ma.
    const cancelNoReason: AlertEvent = { ...makeEvent("CANCEL"), kind: "decision" };
    expect(d.formatText(cancelNoReason, rule)).toContain("Thiết lập MUA đã hủy");
    expect(d.formatText(cancelNoReason, rule)).not.toMatch(
      /SCORE_DROP|GATE_DATA|RR_FAILED|MTF_CONFLICT/,
    );
  });

  it("formatText (decision, V11-4b F4): explanation hien ngay duoi diem so o PRE/CONFIRM, thieu thi bo dong", () => {
    const d = new NotificationDispatcher({ senders: {} });
    const rule = makeRule(["popup"]);
    const f4 =
      "Các điều kiện mua đang đồng thuận hơn điều kiện bán. Đây là ứng viên theo quy tắc cửa sổ — chưa phải lệnh.";
    const pre: AlertEvent = {
      ...makeEvent("PRE"),
      kind: "decision",
      payload: { buyScore: 78, explanation: f4 },
    };
    const text = d.formatText(pre, rule);
    const scoreIdx = text.indexOf("Điểm MUA 78/100");
    const f4Idx = text.indexOf(f4);
    expect(scoreIdx).toBeGreaterThanOrEqual(0);
    expect(f4Idx).toBeGreaterThan(scoreIdx);

    const confirm: AlertEvent = {
      ...makeEvent("CONFIRM"),
      kind: "decision",
      payload: {
        buyScore: 82,
        explanation:
          "Các điều kiện mua đang đồng thuận hơn điều kiện bán. Đây là đã xác nhận theo quy tắc cửa sổ — chưa phải lệnh.",
      },
    };
    expect(d.formatText(confirm, rule)).toContain("Đây là đã xác nhận theo quy tắc cửa sổ");

    // Thieu explanation -> khong co dong F4, khong bia.
    const noF4: AlertEvent = {
      ...makeEvent("PRE"),
      kind: "decision",
      payload: { buyScore: 78 },
    };
    expect(d.formatText(noF4, rule)).not.toContain("ứng viên theo quy tắc cửa sổ");
  });

  it("formatText (decision, V11-4b R5 §3.4): PRE co remainingSec thi tieu de ghi 'còn N giây tới khi nến đóng'", () => {
    const d = new NotificationDispatcher({ senders: {} });
    const rule = makeRule(["popup"]);
    const pre: AlertEvent = {
      ...makeEvent("PRE"),
      kind: "decision",
      payload: { buyScore: 78, remainingSec: 42 },
    };
    expect(d.formatText(pre, rule)).toContain("còn 42 giây tới khi nến đóng");
    // Thieu remainingSec -> khong co cum "còn ... giây".
    const noRemaining: AlertEvent = {
      ...makeEvent("PRE"),
      kind: "decision",
      payload: { buyScore: 78 },
    };
    expect(d.formatText(noRemaining, rule)).not.toContain("còn");
    // CONFIRM khong ghi "còn N giây" (nen da dong).
    const confirm: AlertEvent = {
      ...makeEvent("CONFIRM"),
      kind: "decision",
      payload: { buyScore: 82, remainingSec: 0 },
    };
    expect(d.formatText(confirm, rule)).not.toContain("còn");
  });

  it("formatText: thieu kind -> mac dinh condition (event cu van chay)", () => {
    const d = new NotificationDispatcher({ senders: {} });
    const text = d.formatText(makeEvent("PRE"), makeRule(["popup"]));
    expect(text).toContain("Cảnh báo điều kiện");
    expect(text).not.toMatch(/MUA|BÁN/);
  });
});

describe("formatText — mẫu R5 2026-12-11 (giá-ngưỡng, giai đoạn, EN)", () => {
  // 16:54:00 11/12/2026 gio VN = 09:54:00 UTC.
  const FOUNDER_FIRED_AT = Date.UTC(2026, 11, 11, 9, 54, 0);

  function priceRule(op: AlertRule["conditions"][number]["op"], threshold: number): AlertRule {
    return {
      ...makeRule(["telegram"]),
      name: `Cảnh báo giá XAUUSD @ ${threshold}`,
      conditions: [{ left: "price", op, right: threshold }],
    };
  }

  function priceEvent(
    stage: AlertEvent["stage"],
    price: number,
    payload?: AlertEvent["payload"],
  ): AlertEvent {
    return { ...makeEvent(stage), firedAt: FOUNDER_FIRED_AT, price, payload };
  }

  it("ca Founder (ngưỡng 3583, giá 3730.36893, Xác nhận): nguyên văn mẫu R5 §1 vi", () => {
    const d = new NotificationDispatcher({ senders: {} });
    const text = d.formatText(priceEvent("CONFIRM", 3730.36893), priceRule(">=", 3583));
    expect(text).toBe(
      [
        "[XÁC NHẬN] Cảnh báo giá XAUUSD @ 3583 — giá trên ngưỡng",
        "Mã: XAUUSD (M9)",
        "Ngưỡng: 3.583",
        "Giá hiện tại: 3.730,4",
        "Cao hơn ngưỡng: +147,4 (+4,11%)",
        "Ý nghĩa: theo điều kiện bạn tự đặt, đây là điểm mua (hướng tăng khi giá ở trên ngưỡng) — GoldPulse không đánh giá giá này có tốt hay không. Đây là cảnh báo điều kiện của bạn, không phải thiết lập đạt chuẩn của Decision Engine.",
        "Giai đoạn: Xác nhận — nến đã đóng, điều kiện vẫn đúng",
        "Thời gian: 16:54:00 11/12/2026 (giờ VN)",
        "Không phải khuyến nghị đầu tư.",
      ].join("\n"),
    );
    // >= la trang thai, khong ghi "da vuot".
    expect(text).not.toContain("đã vượt");
    expect(text).not.toMatch(/MUA|BÁN|BUY|SELL/);
  });

  it("ca Founder bản EN: nguyên văn mẫu R5 §1 en", () => {
    const d = new NotificationDispatcher({ senders: {}, language: () => "en" });
    const text = d.formatText(priceEvent("CONFIRM", 3730.36893), priceRule(">=", 3583));
    expect(text).toBe(
      [
        "[CONFIRMED] Cảnh báo giá XAUUSD @ 3583 — above threshold",
        "Symbol: XAUUSD (M9)",
        "Threshold: 3,583",
        "Current price: 3,730.4",
        "Above threshold: +147.4 (+4.11%)",
        "Meaning: under the condition you set, this is a buy point (up direction while price is above the threshold) — GoldPulse does not judge whether this price is a good one. This is your condition alert, not a qualified Decision Engine setup.",
        "Stage: Confirmed — candle closed, condition still holds",
        "Time: 16:54:00 11 Dec 2026 (VN time)",
        "Not investment advice.",
      ].join("\n"),
    );
  });

  it("dưới ngưỡng (<=): hậu tố + khoảng cách âm", () => {
    const d = new NotificationDispatcher({ senders: {} });
    const text = d.formatText(priceEvent("CONFIRM", 3730.36893), priceRule("<=", 3800));
    expect(text).toContain("[XÁC NHẬN] Cảnh báo giá XAUUSD @ 3800 — giá dưới ngưỡng");
    expect(text).toContain("Ngưỡng: 3.800");
    expect(text).toContain("Thấp hơn ngưỡng: -69,6 (-1,83%)");
    expect(text).toContain("Ý nghĩa: theo điều kiện bạn tự đặt, đây là điểm bán (hướng giảm khi giá ở dưới ngưỡng) — GoldPulse không đánh giá giá đã chững lại hay chưa.");
  });

  it("Sớm giá-ngưỡng: dòng giai đoạn gộp còn N giây; thiếu remainingSec thì bỏ cụm", () => {
    const d = new NotificationDispatcher({ senders: {} });
    const pre = d.formatText(
      priceEvent("PRE", 3730.36893, { remainingSec: 37 }),
      priceRule(">=", 3583),
    );
    expect(pre).toContain("[SỚM] Cảnh báo giá XAUUSD @ 3583 — giá trên ngưỡng");
    expect(pre).toContain(
      "Giai đoạn: Sớm — điều kiện đang đúng trong nến, còn 37 giây tới khi nến đóng; chờ nến đóng để xác nhận",
    );
    // Khong con dong "còn N giây" roi rieng.
    expect(pre.split("\n").filter((l) => l.includes("còn 37 giây"))).toHaveLength(1);

    const preNoRemaining = d.formatText(priceEvent("PRE", 3730.36893), priceRule(">=", 3583));
    expect(preNoRemaining).toContain(
      "Giai đoạn: Sớm — điều kiện đang đúng trong nến; chờ nến đóng để xác nhận",
    );
  });

  it("Hủy giá-ngưỡng: thẻ [HỦY] + ý nghĩa giai đoạn", () => {
    const d = new NotificationDispatcher({ senders: {} });
    const text = d.formatText(priceEvent("CANCEL", 3570), priceRule(">=", 3583));
    expect(text).toContain("[HỦY] Cảnh báo giá XAUUSD @ 3583 — giá trên ngưỡng");
    expect(text).toContain("Giai đoạn: Đã hủy — nến đã đóng, điều kiện không còn đúng");
    expect(text).toContain("Thấp hơn ngưỡng: -13,0 (-0,36%)");
  });

  it("crossAbove/crossBelow ghi 'đã cắt'; == đúng ngưỡng khoảng cách 0", () => {
    const d = new NotificationDispatcher({ senders: {} });
    expect(d.formatText(priceEvent("CONFIRM", 3590), priceRule("crossAbove", 3583))).toContain(
      "— đã cắt lên trên ngưỡng",
    );
    expect(d.formatText(priceEvent("CONFIRM", 3570), priceRule("crossBelow", 3583))).toContain(
      "— đã cắt xuống dưới ngưỡng",
    );
    const at = d.formatText(priceEvent("CONFIRM", 3583), priceRule("==", 3583));
    expect(at).toContain("— giá bằng ngưỡng");
    expect(at).toContain("Đúng ngưỡng: 0 (0%)");
  });

  it("giá nhỏ < 100: 3 chữ số thập phân, ngưỡng bỏ 0 thừa", () => {
    const d = new NotificationDispatcher({ senders: {} });
    const rule: AlertRule = {
      ...priceRule(">=", 0.5),
      symbol: "XRPUSDT",
      name: "Cảnh báo giá XRPUSDT @ 0.5",
    };
    const text = d.formatText(priceEvent("CONFIRM", 0.5234), rule);
    expect(text).toContain("Ngưỡng: 0,5");
    expect(text).toContain("Giá hiện tại: 0,523");
    expect(text).toContain("Cao hơn ngưỡng: +0,023 (+4,68%)");
  });

  it("điều kiện chung EN + dòng phụ PRE EN (cắt lead, dự phóng)", () => {
    const d = new NotificationDispatcher({ senders: {}, language: () => "en" });
    const rule: AlertRule = {
      ...makeRule(["telegram"]),
      conditions: [{ left: "rsi.value", op: ">", right: 60 }],
    };
    const event: AlertEvent = {
      ...priceEvent("PRE", 3669.13, {
        remainingSec: 30,
        requestedLeadTimeSec: 60,
        effectiveLeadTimeSec: 30,
        projected: true,
      }),
    };
    const text = d.formatText(event, rule);
    expect(text).toContain("[PRE] Condition alert — Cảnh báo mẫu");
    expect(text).toContain("Symbol: XAUUSD (M9)");
    expect(text).toContain("Current price: 3,669.1");
    expect(text).toContain(
      "Stage: Pre — condition holds inside the candle, 30s to candle close; waiting for the close to confirm",
    );
    expect(text).toContain("The M9 timeframe can warn at most 30s ahead");
    expect(text).toContain("Projected — low confidence");
    expect(text).toContain("Time: 16:54:00 11 Dec 2026 (VN time)");
    expect(text.trimEnd().endsWith("Not investment advice.")).toBe(true);
    expect(text).not.toMatch(/MUA|BÁN|BUY|SELL/);
  });

  it("decision EN: tiêu đề/điểm/kế hoạch/dòng phụ + số định dạng; F4 giữ nguyên tiếng Việt", () => {
    const d = new NotificationDispatcher({ senders: {}, language: () => "en" });
    const rule = makeRule(["telegram"]);
    const f4 = "Các điều kiện mua đang đồng thuận hơn điều kiện bán.";
    const pre: AlertEvent = {
      ...priceEvent("PRE", 3669.13, {
        buyScore: 78,
        tradeEntry: 3669.13,
        tradeSl: 3660,
        tradeTp: 3690,
        tradeRr: 2.4,
        remainingSec: 42,
        explanation: f4,
      }),
      kind: "decision",
    };
    const text = d.formatText(pre, rule);
    expect(text).toContain(
      "Qualified BUY setup — Candidate, waiting for confirmation (PRE) — 42s to candle close",
    );
    expect(text).toContain("Symbol: XAUUSD (M9)");
    expect(text).toContain("Current price: 3,669.1");
    expect(text).toContain("BUY score 78/100");
    expect(text).toContain(f4);
    expect(text).toContain("Trade plan:");
    expect(text).toContain("Entry: 3,669.1");
    expect(text).toContain("Stop loss: 3,660.0");
    expect(text).toContain("Take profit: 3,690.0");
    expect(text).toContain("R:R: 2.4");
    expect(text).toContain(
      "The score is signal agreement, not a win probability. It is normalized over the groups with data — see score details.",
    );
    expect(text.trimEnd().endsWith("Not investment advice.")).toBe(true);

    const confirm: AlertEvent = {
      ...priceEvent("CONFIRM", 3669.13, { sellScore: 81.2 }),
      kind: "decision",
    };
    const sellRule: AlertRule = { ...rule, side: "SELL" };
    expect(d.formatText(confirm, sellRule)).toContain("Qualified SELL setup — Confirmed");
    expect(d.formatText(confirm, sellRule)).toContain("SELL score 81.2/100");

    const cancel: AlertEvent = {
      ...priceEvent("CANCEL", 3669.13, { cancelReason: "Điểm giảm dưới ngưỡng" }),
      kind: "decision",
    };
    const cancelText = d.formatText(cancel, rule);
    expect(cancelText).toContain("BUY setup cancelled — Điểm giảm dưới ngưỡng");
    expect(cancelText).toContain(
      "Cancelled does not mean you lost a trade. It means this setup no longer qualifies.",
    );
  });

  it("ngôn ngữ lấy tại thời điểm gửi qua getter (đổi trong phiên)", () => {
    let lang: "vi" | "en" = "vi";
    const d = new NotificationDispatcher({ senders: {}, language: () => lang });
    const rule = priceRule(">=", 3583);
    expect(d.formatText(priceEvent("CONFIRM", 3730.36893), rule)).toContain("giá trên ngưỡng");
    lang = "en";
    expect(d.formatText(priceEvent("CONFIRM", 3730.36893), rule)).toContain("above threshold");
  });
});
