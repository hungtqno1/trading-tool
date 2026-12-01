/**
 * Hotfix #4 (01/12/2026) — ghi chu Telegram o tab Canh bao phai theo
 * trang thai cau hinh that, khong cung hien "chua cau hinh" khi Founder
 * da nhap bot token + chatId (13:55). Ham chon key la ham thuan de test
 * duoc (vitest chay node, khong render React); viec doc store that do
 * checkTelegramConfigured dam nhan (da co test o hotfix #3).
 */
import { describe, expect, it } from "vitest";
import { telegramNoteKey } from "./RightPanel.js";

describe("telegramNoteKey — key ghi chu Telegram theo trang thai cau hinh", () => {
  it("da cau hinh -> key alert.telegramOn", () => {
    expect(telegramNoteKey(true)).toBe("alert.telegramOn");
  });

  it("chua cau hinh -> key alert.telegramOff", () => {
    expect(telegramNoteKey(false)).toBe("alert.telegramOff");
  });
});
