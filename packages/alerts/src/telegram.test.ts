/**
 * Test TelegramChannel — TC-09 (retry khi lỗi mạng tạm thời) + các trường
 * hợp biên: 401 không retry, chưa cấu hình không gọi mạng.
 */
import { describe, expect, it } from "vitest";
import { TelegramChannel } from "./telegram.js";
import type { TelegramCredentialStore, TelegramCredentials } from "./telegram.js";

const CREDS: TelegramCredentials = { botToken: "123456:ABC-DEF", chatId: "987654321" };

function okStore(creds: TelegramCredentials | null = CREDS): TelegramCredentialStore {
  return { getCredentials: async () => creds };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

interface CapturedCall {
  url: string;
  body: string;
}

/** Mock fetch ghi lại URL/body và trả về các response theo kịch bản. */
function scriptedFetch(script: Array<Response | Error>): {
  fetchImpl: typeof fetch;
  calls: CapturedCall[];
} {
  const calls: CapturedCall[] = [];
  let i = 0;
  const fetchImpl: typeof fetch = async (input, init) => {
    calls.push({
      url: String(input),
      body: typeof init?.body === "string" ? init.body : "",
    });
    const next = script[Math.min(i, script.length - 1)] as Response | Error;
    i += 1;
    if (next instanceof Error) throw next;
    return next;
  };
  return { fetchImpl, calls };
}

describe("TelegramChannel", () => {
  it("gửi thành công: POST đúng URL + body { chat_id, text }", async () => {
    const { fetchImpl, calls } = scriptedFetch([jsonResponse(200, { ok: true, result: {} })]);
    const ch = new TelegramChannel({ store: okStore(), fetchImpl, baseDelayMs: 1 });
    expect(await ch.isConfigured()).toBe(true);
    const res = await ch.send("hello");
    expect(res).toEqual({ ok: true, retryable: false });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.telegram.org/bot123456%3AABC-DEF/sendMessage");
    const body = JSON.parse(calls[0]?.body ?? "") as { chat_id: string; text: string };
    expect(body).toEqual({ chat_id: "987654321", text: "hello" });
  });

  it("TC-09: lỗi mạng tạm thời 2 lần rồi thành công → retry và gửi được", async () => {
    const netErr = new Error("network down");
    const { fetchImpl, calls } = scriptedFetch([
      netErr,
      netErr,
      jsonResponse(200, { ok: true, result: {} }),
    ]);
    const ch = new TelegramChannel({ store: okStore(), fetchImpl, baseDelayMs: 1 });
    const res = await ch.send("hello");
    expect(res).toEqual({ ok: true, retryable: false });
    expect(calls).toHaveLength(3);
  });

  it("HTTP 500 tạm thời rồi thành công → retry và gửi được", async () => {
    const { fetchImpl, calls } = scriptedFetch([
      jsonResponse(500, { ok: false, error_code: 500 }),
      jsonResponse(200, { ok: true, result: {} }),
    ]);
    const ch = new TelegramChannel({ store: okStore(), fetchImpl, baseDelayMs: 1 });
    const res = await ch.send("hello");
    expect(res).toEqual({ ok: true, retryable: false });
    expect(calls).toHaveLength(2);
  });

  it("HTTP 500 kéo dài → hết maxRetries, trả retryable=true", async () => {
    const { fetchImpl, calls } = scriptedFetch([jsonResponse(500, { ok: false, error_code: 500 })]);
    const ch = new TelegramChannel({ store: okStore(), fetchImpl, maxRetries: 2, baseDelayMs: 1 });
    const res = await ch.send("hello");
    expect(res).toEqual({ ok: false, retryable: true });
    expect(calls).toHaveLength(3); // 1 lần đầu + 2 lần retry
  });

  it("HTTP 401 (token sai) → KHÔNG retry, retryable=false", async () => {
    const { fetchImpl, calls } = scriptedFetch([
      jsonResponse(401, { ok: false, error_code: 401, description: "Unauthorized" }),
    ]);
    const ch = new TelegramChannel({ store: okStore(), fetchImpl, baseDelayMs: 1 });
    const res = await ch.send("hello");
    expect(res).toEqual({ ok: false, retryable: false });
    expect(calls).toHaveLength(1);
  });

  it("chưa cấu hình (store trả null) → không gọi mạng, trả ok=false", async () => {
    const { fetchImpl, calls } = scriptedFetch([jsonResponse(200, { ok: true })]);
    const ch = new TelegramChannel({ store: okStore(null), fetchImpl, baseDelayMs: 1 });
    expect(await ch.isConfigured()).toBe(false);
    const res = await ch.send("hello");
    expect(res).toEqual({ ok: false, retryable: false });
    expect(calls).toHaveLength(0);
  });

  it("token hoặc chatId rỗng → coi như chưa cấu hình", async () => {
    const { fetchImpl, calls } = scriptedFetch([jsonResponse(200, { ok: true })]);
    const ch = new TelegramChannel({
      store: okStore({ botToken: "", chatId: "987654321" }),
      fetchImpl,
      baseDelayMs: 1,
    });
    expect(await ch.isConfigured()).toBe(false);
    expect(await ch.send("hello")).toEqual({ ok: false, retryable: false });
    expect(calls).toHaveLength(0);
  });
});
