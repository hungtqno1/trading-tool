/**
 * HOTFIX #3 addendum — Telegram checkbox không tick được (Founder 01/12/2026).
 *
 * Dialog tạo cảnh báo hardcode checkbox Telegram `checked={false} disabled`,
 * không có state chTelegram, collectChannels() không bao giờ push "telegram"
 * — nên dù đã nhập bot token + chatId ở Cài đặt thì checkbox vẫn khóa.
 *
 * Test ở tầng logic (vitest chạy môi trường node, không có jsdom nên không
 * render React — phần render do Founder kiểm tay trên .msi mới):
 *  (a) checkTelegramConfigured: chỉ true khi CẢ bot token VÀ chatId đều có
 *      (cùng điều kiện TelegramChannel của engine dùng để gửi thật);
 *  (b) buildAlertChannels: gom đúng kênh, "telegram" chỉ khi được tick;
 *  (c) rule tạo ra mang kênh telegram khi người dùng tick.
 */

import { describe, expect, it } from "vitest";
import {
  InMemoryCredentialStore,
  type CredentialStore,
} from "@goldpulse/providers/src/credentials.js";
import {
  buildAlertChannels,
  buildTrendMomentumRule,
  checkTelegramConfigured,
} from "./AlertDialog.js";

describe("checkTelegramConfigured — Telegram chỉ bật khi đã nhập đủ 2 trường", () => {
  it("chưa nhập gì -> false", async () => {
    const store = new InMemoryCredentialStore();
    await expect(checkTelegramConfigured(store)).resolves.toBe(false);
  });

  it("chỉ có bot token -> false", async () => {
    const store = new InMemoryCredentialStore();
    await store.set("telegram-bot-token", "123456:ABC-DEF");
    await expect(checkTelegramConfigured(store)).resolves.toBe(false);
  });

  it("chỉ có chatId -> false", async () => {
    const store = new InMemoryCredentialStore();
    await store.set("telegram-chat-id", "580418201");
    await expect(checkTelegramConfigured(store)).resolves.toBe(false);
  });

  it("đủ bot token + chatId -> true", async () => {
    const store = new InMemoryCredentialStore();
    await store.set("telegram-bot-token", "123456:ABC-DEF");
    await store.set("telegram-chat-id", "580418201");
    await expect(checkTelegramConfigured(store)).resolves.toBe(true);
  });

  it("xóa chatId sau khi đã đủ -> false trở lại", async () => {
    const store = new InMemoryCredentialStore();
    await store.set("telegram-bot-token", "123456:ABC-DEF");
    await store.set("telegram-chat-id", "580418201");
    await store.delete("telegram-chat-id");
    await expect(checkTelegramConfigured(store)).resolves.toBe(false);
  });

  it("store đọc lỗi -> false (không throw ra dialog)", async () => {
    const broken: CredentialStore = {
      get: async () => {
        throw new Error("credential backend loi");
      },
      set: async () => {},
      delete: async () => {},
      has: async () => false,
    };
    await expect(checkTelegramConfigured(broken)).resolves.toBe(false);
  });
});

describe("buildAlertChannels — gom kênh gửi, telegram chỉ khi được tick", () => {
  it("không tick gì -> []", () => {
    expect(
      buildAlertChannels({ popup: false, sound: false, toast: false, telegram: false }),
    ).toEqual([]);
  });

  it("chỉ tick telegram -> [telegram]", () => {
    expect(
      buildAlertChannels({ popup: false, sound: false, toast: false, telegram: true }),
    ).toEqual(["telegram"]);
  });

  it("tick hết -> đủ 4 kênh, đúng thứ tự popup/sound/toast/telegram", () => {
    expect(buildAlertChannels({ popup: true, sound: true, toast: true, telegram: true })).toEqual([
      "popup",
      "sound",
      "toast",
      "telegram",
    ]);
  });

  it("popup + telegram (không sound/toast) -> [popup, telegram]", () => {
    expect(buildAlertChannels({ popup: true, sound: false, toast: false, telegram: true })).toEqual(
      ["popup", "telegram"],
    );
  });
});

describe("rule tạo ra mang kênh telegram khi người dùng tick", () => {
  it("preset xu hướng BUY + tick telegram -> rule.channels có telegram", () => {
    const rule = buildTrendMomentumRule({
      symbol: "XAUUSD",
      timeframe: "M1",
      side: "BUY",
      leadTimeSec: 60,
      cooldownBars: 0,
      channels: buildAlertChannels({
        popup: true,
        sound: false,
        toast: false,
        telegram: true,
      }),
    });
    expect(rule.channels).toEqual(["popup", "telegram"]);
  });

  it("không tick telegram -> rule.channels không có telegram (không hồi quy)", () => {
    const rule = buildTrendMomentumRule({
      symbol: "XAUUSD",
      timeframe: "M1",
      side: "BUY",
      leadTimeSec: 60,
      cooldownBars: 0,
      channels: buildAlertChannels({
        popup: true,
        sound: true,
        toast: false,
        telegram: false,
      }),
    });
    expect(rule.channels).toEqual(["popup", "sound"]);
    expect(rule.channels).not.toContain("telegram");
  });
});
