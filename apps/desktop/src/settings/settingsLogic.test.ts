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
  validateOandaAccountId,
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

  it("accountID OANDA chi chu/so/dau -", () => {
    expect(validateOandaAccountId("101-001-1234567-001")).toBeNull();
    expect(validateOandaAccountId("101 001")).not.toBeNull();
    expect(validateOandaAccountId("")).not.toBeNull();
  });

  it("validateFieldValue chon dung validator theo id", () => {
    expect(validateFieldValue("telegram-bot-token", "123456:FAKE-TOKEN-abcdef")).toBeNull();
    expect(validateFieldValue("telegram-chat-id", "987654321")).toBeNull();
    expect(validateFieldValue("oanda-account", "101-001-1234567-001")).toBeNull();
    expect(validateFieldValue("twelvedata", "FAKE-KEY")).toBeNull();
    expect(validateFieldValue("twelvedata", "")).not.toBeNull();
  });
});

describe("field/group (man Cai dat GD5)", () => {
  it("du 10 field, 8 nhom; OANDA + Telegram co 2 field", () => {
    expect(fieldDef("twelvedata").provider).toBe("Twelve Data");
    expect(fieldDef("telegram-bot-token").secret).toBe(true);
    expect(fieldDef("telegram-chat-id").secret).toBe(false);
    expect(fieldDef("oanda-account").secret).toBe(false);
    expect(groupOf("oanda").fieldIds).toEqual(["oanda", "oanda-account"]);
    expect(groupOf("telegram-chat-id").fieldIds).toEqual([
      "telegram-bot-token",
      "telegram-chat-id",
    ]);
    expect(() => fieldDef("binance" as CredentialId)).toThrow();
  });
});

describe("computeMissingKeys (FirstRunModal)", () => {
  it("chua cau hinh gi -> du 4 dong nhu GD3", () => {
    expect(computeMissingKeys({})).toEqual([
      { name: "Twelve Data", detail: "vàng live + huấn luyện AI cho vàng" },
      { name: "AllTick", detail: "" },
      { name: "OANDA", detail: "tài khoản + token + accountID" },
      { name: "MarketAux / FRED / goldApi.dev / CoinGecko Demo", detail: "" },
    ]);
    expect(allDataKeysConfigured({})).toBe(false);
  });

  it("nhap du Twelve Data + AllTick + OANDA thi chi con dong tin tuc/vi mo", () => {
    const configured = {
      twelvedata: true,
      alltick: true,
      oanda: true,
      "oanda-account": true,
    };
    expect(computeMissingKeys(configured)).toEqual([
      { name: "MarketAux / FRED / goldApi.dev / CoinGecko Demo", detail: "" },
    ]);
  });

  it("OANDA thieu accountID thi dong OANDA van hien", () => {
    expect(computeMissingKeys({ twelvedata: true, alltick: true, oanda: true })).toEqual([
      { name: "OANDA", detail: "tài khoản + token + accountID" },
      { name: "MarketAux / FRED / goldApi.dev / CoinGecko Demo", detail: "" },
    ]);
  });

  it("nhap du het -> khong con dong nao", () => {
    const all: Partial<Record<CredentialId, boolean>> = {
      twelvedata: true,
      alltick: true,
      oanda: true,
      "oanda-account": true,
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
    const gate = canCheckConnection("OANDA", { oanda: true });
    expect(gate.ok).toBe(false);
    if (!gate.ok) expect(gate.reason).toContain("AccountID OANDA");
  });

  it("du key -> cho phep", () => {
    expect(canCheckConnection("OANDA", { oanda: true, "oanda-account": true })).toEqual({
      ok: true,
    });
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
    // Field thu 2 cua cung nhom (OANDA) cung xoa dung nhom.
    const oanda = clearCheckResultForField(
      { OANDA: { ok: true, detail: "OK cu" }, Telegram: { ok: true, detail: "OK" } },
      "oanda-account",
    );
    expect(oanda).toEqual({ Telegram: { ok: true, detail: "OK" } });
  });

  it("chi phim Escape moi dong modal", () => {
    expect(isEscapeKey("Escape")).toBe(true);
    expect(isEscapeKey("Esc")).toBe(false);
    expect(isEscapeKey("Enter")).toBe(false);
    expect(isEscapeKey("")).toBe(false);
  });
});
