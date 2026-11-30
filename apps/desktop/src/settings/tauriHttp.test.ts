/**
 * Test fetch qua Rust (http_fetch) — HOTFIX #2, CORS (ADR-0031).
 *
 * Loi goc: AllTick + FRED khong tra Access-Control-Allow-Origin nen
 * WebView2 chan fetch trinh duyet; unit test mock fetch khong ap
 * CORS nen CI khong bat duoc. Test nay assert:
 *  (1) allowlist TS khop dung 17 host trong CSP connect-src cua
 *      tauri.conf.json that (them host moi ma quen sua 1 trong 2
 *      cho se fail);
 *  (2) URL ngoai allowlist / http / subdomain gia mao bi chan TRUOC
 *      khi invoke (Rust kiem tra lai o main.rs);
 *  (3) createTauriFetch goi dung lenh "http_fetch" voi method/URL/
 *      headers/body va tra ve Response dung status + body;
 *  (4) loi invoke / phan hoi sai dinh dang truyen thang len tren
 *      (fetchJson / describeError xu ly nhu loi fetch binh thuong).
 * Toan bo test dung invoke mock — khong goi mang, khong dung key that.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  TAURI_HTTP_ALLOWED_HOSTS,
  TAURI_HTTP_COMMAND,
  createTauriFetch,
  isTauriHttpUrl,
} from "./tauriHttp.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const TAURI_CONF = join(REPO_ROOT, "apps", "desktop", "src-tauri", "tauri.conf.json");

function cspConnectSrcHosts(): string[] {
  const raw = JSON.parse(readFileSync(TAURI_CONF, "utf-8")) as {
    app?: { security?: { csp?: string } };
  };
  const csp = raw.app?.security?.csp ?? "";
  const match = /(?:^|;)\s*connect-src\s+([^;]*)/.exec(csp);
  expect(match).not.toBeNull();
  if (match === null) throw new Error("khong tim thay connect-src trong CSP");
  const group = match[1];
  if (group === undefined) throw new Error("khong tim thay connect-src trong CSP");
  const origins = group
    .trim()
    .split(/\s+/)
    .filter((o) => o !== "'self'");
  return [...new Set(origins.map((o) => new URL(o).hostname))].sort();
}

describe("tauriHttp — allowlist khop CSP connect-src", () => {
  it("16 host TS = 16 host trong CSP (khong thua, khong thieu)", () => {
    expect([...TAURI_HTTP_ALLOWED_HOSTS].sort()).toEqual(cspConnectSrcHosts());
    expect(TAURI_HTTP_ALLOWED_HOSTS).toHaveLength(16);
  });

  it("host trong danh sach duoc phep, host khac bi chan", () => {
    for (const host of TAURI_HTTP_ALLOWED_HOSTS) {
      expect(isTauriHttpUrl(`https://${host}/ping`)).toBe(true);
    }
    for (const raw of [
      "http://api.twelvedata.com/ping",
      "https://api.twelvedata.com.evil.com/ping",
      "https://evilapi.twelvedata.com/ping",
      "https://example.com/ping",
      "https://api.twelvedata.com:8443/ping",
      "not a url",
    ]) {
      expect(isTauriHttpUrl(raw)).toBe(false);
    }
  });
});

type InvokeCall = { cmd: string; args: Record<string, unknown> };

function mockInvoke(
  reply: (req: { method: string; url: string }) => { status: number; body: string },
): {
  invokeFn: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  calls: InvokeCall[];
} {
  const calls: InvokeCall[] = [];
  const invokeFn = async (cmd: string, args?: Record<string, unknown>): Promise<unknown> => {
    calls.push({ cmd, args: args ?? {} });
    const req = (args?.req ?? {}) as { method: string; url: string };
    return reply(req);
  };
  return { invokeFn, calls };
}

describe("createTauriFetch — goi lenh Rust va tra Response", () => {
  it("GET truyen dung method/URL, tra ve status + body JSON", async () => {
    const { invokeFn, calls } = mockInvoke(() => ({
      status: 200,
      body: JSON.stringify({ ok: true }),
    }));
    const fetchImpl = createTauriFetch(invokeFn);
    const res = await fetchImpl("https://api.twelvedata.com/time_series?symbol=XAUUSD");
    expect(res.status).toBe(200);
    expect(res.ok).toBe(true);
    expect(await res.json()).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.cmd).toBe(TAURI_HTTP_COMMAND);
    const req = calls[0]?.args.req as { method: string; url: string; headers: unknown };
    expect(req.method).toBe("GET");
    expect(req.url).toBe("https://api.twelvedata.com/time_series?symbol=XAUUSD");
    expect(req.headers).toEqual([]);
  });

  it("POST truyen method/headers/body (AllTick /v1/quote)", async () => {
    const { invokeFn, calls } = mockInvoke(() => ({
      status: 200,
      body: JSON.stringify({ ret: 200, data: { tick_list: [] } }),
    }));
    const fetchImpl = createTauriFetch(invokeFn);
    const res = await fetchImpl("https://quote.alltick.co/quote-b-api/v1/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": "FAKE" },
      body: JSON.stringify({ trace: "x", data: {} }),
    });
    expect(res.status).toBe(200);
    const req = calls[0]?.args.req as {
      method: string;
      url: string;
      headers: Array<[string, string]>;
      body: string;
    };
    expect(req.method).toBe("POST");
    expect(req.url).toContain("quote.alltick.co");
    expect(req.headers).toContainEqual(["Content-Type", "application/json"]);
    expect(req.headers).toContainEqual(["X-API-Key", "FAKE"]);
    expect(JSON.parse(req.body)).toEqual({ trace: "x", data: {} });
  });

  it("status loi (401) van tra ve Response de fetchJson doi thanh HttpError", async () => {
    const { invokeFn } = mockInvoke(() => ({ status: 401, body: "{}" }));
    const fetchImpl = createTauriFetch(invokeFn);
    const res = await fetchImpl("https://api.stlouisfed.org/fred/series/observations");
    expect(res.status).toBe(401);
    expect(res.ok).toBe(false);
  });

  it("URL ngoai allowlist -> throw truoc khi invoke", async () => {
    const { invokeFn, calls } = mockInvoke(() => ({ status: 200, body: "{}" }));
    const fetchImpl = createTauriFetch(invokeFn);
    await expect(fetchImpl("https://example.com/ping")).rejects.toThrow(TypeError);
    expect(calls).toHaveLength(0);
  });

  it("body khong phai string -> throw, khong invoke", async () => {
    const { invokeFn, calls } = mockInvoke(() => ({ status: 200, body: "{}" }));
    const fetchImpl = createTauriFetch(invokeFn);
    await expect(
      fetchImpl("https://quote.alltick.co/quote-b-api/v1/quote", {
        method: "POST",
        body: new URLSearchParams({ a: "1" }),
      }),
    ).rejects.toThrow(TypeError);
    expect(calls).toHaveLength(0);
  });

  it("invoke loi -> throw thang (fetchJson retry / bao loi chung)", async () => {
    const invokeFn = async (): Promise<unknown> => {
      throw new Error("host not allowed");
    };
    const fetchImpl = createTauriFetch(invokeFn);
    await expect(fetchImpl("https://api.twelvedata.com/ping")).rejects.toThrow("host not allowed");
  });

  it("phan hoi sai dinh dang -> throw", async () => {
    const invokeFn = async (): Promise<unknown> => ({ status: "200", body: "{}" });
    const fetchImpl = createTauriFetch(invokeFn);
    await expect(fetchImpl("https://api.twelvedata.com/ping")).rejects.toThrow(
      "phan hoi khong hop le",
    );
  });
});
