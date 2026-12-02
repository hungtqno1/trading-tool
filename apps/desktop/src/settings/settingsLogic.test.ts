import { describe, expect, it } from "vitest";
import type { CredentialId } from "@goldpulse/providers/src/credentials.js";
import {
  allDataKeysConfigured,
  canCheckConnection,
  clearCheckResultForField,
  computeMissingKeys,
  fieldDef,
  groupOf,
  isEscapeKey,
  savedWhereNote,
  storageNote,
  validateFieldValue,
  validateSecretValue,
  validateTelegramBotToken,
  validateTelegramChatId,
} from "./settingsLogic.js";

describe("validate (man Cai dat GD5)", () => {
  it("secret: rong / co khoang trang / qua dai thi loi", () => {
    expect(validateSecretValue("")).toBe("Chưa nhập key");
    expect(validateSecretValue("   ")).toBe("Chưa nhập key");
    expect(validateSecretValue("abc def")).toBe("Key không chứa khoảng trắng");
    expect(validateSecretValue("x".repeat(2049))).toBe("Key quá dài");
    expect(validateSecretValue("FAKE-KEY-123")).toBeNull();
  });

  it("bot token phai co dang <so>:<chuoi>", () => {
    expect(validateTelegramBotToken("123456:FAKE-TOKEN-abcdef")).toBeNull();
    expect(validateTelegramBotToken("FAKE-TOKEN-KHONG-CO-HAI-CHAM")).not.toBeNull();
    expect(validateTelegramBotToken("abc:short")).not.toBeNull();
    expect(validateTelegramBotToken("")).toBe("Chưa nhập key");
  });

  it("chatId la day so, cho phep dau - (nhom)", () => {
    expect(validateTelegramChatId("987654321")).toBeNull();
    expect(validateTelegramChatId("-1001234567890")).toBeNull();
    expect(validateTelegramChatId("abc123")).not.toBeNull();
    expect(validateTelegramChatId("123")).not.toBeNull();
    expect(validateTelegramChatId("")).not.toBeNull();
  });

  it("validateFieldValue chon dung validator theo id", () => {
    expect(validateFieldValue("telegram-bot-token", "123456:FAKE-TOKEN-abcdef")).toBeNull();
    expect(validateFieldValue("telegram-chat-id", "987654321")).toBeNull();
    expect(validateFieldValue("twelvedata", "FAKE-KEY")).toBeNull();
    expect(validateFieldValue("twelvedata", "")).not.toBeNull();
  });
});

describe("field/group (man Cai dat GD5)", () => {
  it("du 8 field, 7 nhom; chi Telegram co 2 field (V11-3b D-38: bo OANDA)", () => {
    expect(fieldDef("twelvedata").provider).toBe("Twelve Data");
    expect(fieldDef("telegram-bot-token").secret).toBe(true);
    expect(fieldDef("telegram-chat-id").secret).toBe(false);
    expect(groupOf("telegram-chat-id").fieldIds).toEqual([
      "telegram-bot-token",
      "telegram-chat-id",
    ]);
    expect(() => fieldDef("oanda" as CredentialId)).toThrow();
    expect(() => fieldDef("oanda-account" as CredentialId)).toThrow();
    expect(() => fieldDef("binance" as CredentialId)).toThrow();
  });

  it("nhom chia 2 muc: Twelve Data bat buoc, con lai tuy chon (V11-3b spec §3.5)", () => {
    expect(groupOf("twelvedata").section).toBe("required");
    expect(groupOf("twelvedata").registerUrl).toBe("https://twelvedata.com/register");
    expect(groupOf("alltick").section).toBe("optional");
    expect(groupOf("telegram-chat-id").section).toBe("optional");
  });

  it("AllTick ghi dung vai tro: du phong, chua dung cho bieu do (V11-3b D-42)", () => {
    expect(fieldDef("alltick").hint).toContain("Dự phòng (chưa dùng cho biểu đồ)");
  });
});

describe("computeMissingKeys (FirstRunModal)", () => {
  it("chua cau hinh gi -> du 3 dong (V11-3b D-38: bo dong OANDA)", () => {
    expect(computeMissingKeys({})).toEqual([
      { name: "Twelve Data", detail: "vàng live + huấn luyện AI cho vàng" },
      { name: "AllTick", detail: "" },
      { name: "MarketAux / FRED / goldApi.dev / CoinGecko Demo", detail: "" },
    ]);
    expect(allDataKeysConfigured({})).toBe(false);
  });

  it("nhap du Twelve Data + AllTick thi chi con dong tin tuc/vi mo", () => {
    const configured = {
      twelvedata: true,
      alltick: true,
    };
    expect(computeMissingKeys(configured)).toEqual([
      { name: "MarketAux / FRED / goldApi.dev / CoinGecko Demo", detail: "" },
    ]);
  });

  it("nhap du het -> khong con dong nao", () => {
    const all: Partial<Record<CredentialId, boolean>> = {
      twelvedata: true,
      alltick: true,
      marketaux: true,
      fred: true,
      goldapi: true,
      coingecko: true,
    };
    expect(computeMissingKeys(all)).toEqual([]);
    expect(allDataKeysConfigured(all)).toBe(true);
  });
});

describe("canCheckConnection (chi goi mang khi da nhap key)", () => {
  it("chua cau hinh -> chan, neu ro field thieu", () => {
    const gate = canCheckConnection("Telegram", { "telegram-bot-token": true });
    expect(gate.ok).toBe(false);
    if (!gate.ok) expect(gate.reason).toContain("ChatId Telegram");
  });

  it("du key -> cho phep", () => {
    expect(
      canCheckConnection("Telegram", {
        "telegram-bot-token": true,
        "telegram-chat-id": true,
      }),
    ).toEqual({ ok: true });
    expect(canCheckConnection("Twelve Data", { twelvedata: true })).toEqual({ ok: true });
    expect(canCheckConnection("Twelve Data", {})).toMatchObject({ ok: false });
  });

  it("nhom la -> chan", () => {
    expect(canCheckConnection("KhongCo", {})).toMatchObject({ ok: false });
  });
});

describe("storageNote / savedWhereNote (bao ro luu o dau)", () => {
  it("demo -> vo hieu hoa o nhap; credential-manager -> DPAPI; session -> phien", () => {
    expect(storageNote("session", true)).toContain("không nhập/lưu key thật");
    expect(storageNote("credential-manager", false)).toContain("Windows Credential Manager");
    expect(storageNote("credential-manager", false)).toContain("DPAPI");
    expect(storageNote("session", false)).toContain("bộ nhớ phiên");
    expect(savedWhereNote("credential-manager", false)).toBe(
      "Đã lưu trong Windows Credential Manager",
    );
    expect(savedWhereNote("session", false)).toContain("bộ nhớ phiên");
    expect(savedWhereNote("session", true)).toContain("không lưu key");
  });
});

describe("hotfix CSP/Settings — xoa ket qua kiem tra cu + phim Esc", () => {
  it("Luu/Xoa key cua field thi xoa ket qua cua nhom do, giu nhom khac", () => {
    const results = {
      "Twelve Data": { ok: true, detail: "OK cu" },
      AllTick: { ok: false, reason: "Loi cu" },
    };
    const next = clearCheckResultForField(results, "twelvedata");
    expect(next).toEqual({ AllTick: { ok: false, reason: "Loi cu" } });
    // Khong sua record goc.
    expect(results).toEqual({
      "Twelve Data": { ok: true, detail: "OK cu" },
      AllTick: { ok: false, reason: "Loi cu" },
    });
    // Field thu 2 cua cung nhom (Telegram) cung xoa dung nhom.
    const telegram = clearCheckResultForField(
      { Telegram: { ok: true, detail: "OK cu" }, AllTick: { ok: true, detail: "OK" } },
      "telegram-chat-id",
    );
    expect(telegram).toEqual({ AllTick: { ok: true, detail: "OK" } });
  });

  it("chi phim Escape moi dong modal", () => {
    expect(isEscapeKey("Escape")).toBe(true);
    expect(isEscapeKey("Esc")).toBe(false);
    expect(isEscapeKey("Enter")).toBe(false);
    expect(isEscapeKey("")).toBe(false);
  });
});
