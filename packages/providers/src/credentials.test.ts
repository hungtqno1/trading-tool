import { describe, expect, it } from "vitest";
import {
  CREDENTIAL_IDS,
  createApiKeyStore,
  createTelegramCredentialStore,
  InMemoryCredentialStore,
  isCredentialId,
  maskSecret,
  normalizeCredentialValue,
} from "./credentials.js";

/** Toàn bộ test dùng GIÁ TRỊ GIẢ — không bao giờ dùng key thật. */
const FAKE_TWELVE_KEY = "FAKE-TWELVE-DATA-KEY-0001";
const FAKE_ALLTICK_KEY = "FAKE-ALLTICK-KEY-0002";
const FAKE_BOT_TOKEN = "123456:FAKE-TELEGRAM-BOT-TOKEN";
const FAKE_CHAT_ID = "987654321";

describe("CredentialStore (GD5 nhom D, NFR-08)", () => {
  it("set/get roundtrip theo tung id, khong lan nhau", async () => {
    const store = new InMemoryCredentialStore();
    await store.set("twelvedata", FAKE_TWELVE_KEY);
    await store.set("alltick", FAKE_ALLTICK_KEY);
    expect(await store.get("twelvedata")).toBe(FAKE_TWELVE_KEY);
    expect(await store.get("alltick")).toBe(FAKE_ALLTICK_KEY);
    expect(await store.get("oanda")).toBeNull();
    expect(await store.has("twelvedata")).toBe(true);
    expect(await store.has("oanda")).toBe(false);
  });

  it("ghi de key cu, delete xoa han, clear xoa het", async () => {
    const store = new InMemoryCredentialStore();
    await store.set("fred", "FAKE-FRED-KEY-A");
    await store.set("fred", "FAKE-FRED-KEY-B");
    expect(await store.get("fred")).toBe("FAKE-FRED-KEY-B");
    await store.delete("fred");
    expect(await store.get("fred")).toBeNull();
    expect(await store.has("fred")).toBe(false);
    await store.set("fred", "FAKE-FRED-KEY-C");
    await store.set("goldapi", "FAKE-GOLDAPI-KEY");
    store.clear();
    expect(await store.get("fred")).toBeNull();
    expect(await store.get("goldapi")).toBeNull();
  });

  it("set cat khoang trang dau/cuoi; tu choi rong / chi khoang trang", async () => {
    const store = new InMemoryCredentialStore();
    await store.set("twelvedata", `  ${FAKE_TWELVE_KEY}  `);
    expect(await store.get("twelvedata")).toBe(FAKE_TWELVE_KEY);
    await expect(store.set("twelvedata", "")).rejects.toThrow();
    await expect(store.set("twelvedata", "   ")).rejects.toThrow();
    // Gia tri cu van nguyen sau lan set loi.
    expect(await store.get("twelvedata")).toBe(FAKE_TWELVE_KEY);
    expect(() => normalizeCredentialValue("x".repeat(2049))).toThrow();
  });

  it("khong tuan ra file/log: JSON.stringify(store) khong chua key", async () => {
    const store = new InMemoryCredentialStore();
    await store.set("twelvedata", FAKE_TWELVE_KEY);
    expect(JSON.stringify(store)).not.toContain(FAKE_TWELVE_KEY);
    expect(JSON.stringify(store)).not.toContain("FAKE");
  });

  it("isCredentialId nhan dung 10 id, tu choi id la", () => {
    for (const id of CREDENTIAL_IDS) expect(isCredentialId(id)).toBe(true);
    expect(CREDENTIAL_IDS).toHaveLength(10);
    expect(isCredentialId("binance")).toBe(false);
    expect(isCredentialId("")).toBe(false);
    expect(isCredentialId("twelvedata ")).toBe(false);
  });
});

describe("maskSecret", () => {
  it("chi lo 4 ky tu cuoi, khong lo phan dau", () => {
    const masked = maskSecret(FAKE_TWELVE_KEY);
    expect(masked.endsWith("0001")).toBe(true);
    expect(masked).not.toContain(FAKE_TWELVE_KEY);
    expect(masked).not.toContain("FAKE-TWELVE");
    expect(masked.length).toBeGreaterThan(4);
  });

  it("null/rong/ngan thi khong lo gi", () => {
    expect(maskSecret(null)).toBe("");
    expect(maskSecret(undefined)).toBe("");
    expect(maskSecret("")).toBe("");
    expect(maskSecret("ab")).toBe("••••");
    expect(maskSecret("ab")).not.toContain("ab");
  });
});

describe("createApiKeyStore (adapter cho provider)", () => {
  it("tra key khi co, null khi chua nhap", async () => {
    const store = new InMemoryCredentialStore();
    const apiKeys = createApiKeyStore(store);
    expect(await apiKeys.getKey("twelvedata")).toBeNull();
    await store.set("twelvedata", FAKE_TWELVE_KEY);
    expect(await apiKeys.getKey("twelvedata")).toBe(FAKE_TWELVE_KEY);
  });

  it("provider id la (khong can key) thi tra null, khong throw", async () => {
    const store = new InMemoryCredentialStore();
    const apiKeys = createApiKeyStore(store);
    expect(await apiKeys.getKey("binance")).toBeNull();
    expect(await apiKeys.getKey("")).toBeNull();
  });
});

describe("createTelegramCredentialStore (adapter cho TelegramChannel)", () => {
  it("tra null khi thieu token hoac chatId", async () => {
    const store = new InMemoryCredentialStore();
    const telegram = createTelegramCredentialStore(store);
    expect(await telegram.getCredentials()).toBeNull();
    await store.set("telegram-bot-token", FAKE_BOT_TOKEN);
    expect(await telegram.getCredentials()).toBeNull();
    await store.set("telegram-chat-id", FAKE_CHAT_ID);
    expect(await telegram.getCredentials()).toEqual({
      botToken: FAKE_BOT_TOKEN,
      chatId: FAKE_CHAT_ID,
    });
    await store.delete("telegram-bot-token");
    expect(await telegram.getCredentials()).toBeNull();
  });
});
