import { afterAll, beforeAll, describe, expect, it, vi, type MockInstance } from "vitest";
import type { MarketDataHub } from "@goldpulse/core";
import { createEngine, type EngineHandle } from "./engine.js";
import { getCredentialStore } from "../credentials/tauriCredentialStore.js";
import { useAppStore } from "../store.js";

/**
 * Poller bac V11-3 §1.4 (D-33) — test qua engine that (live, key gia,
 * fetch stub, hub.start spy de khong goi mang). Timer gia lap dieu
 * khien toan bo chu ky 180s / cooldown 30s / dung han 401.
 */
vi.mock("sql.js", () => ({
  default: async () => {
    throw new Error("sql.js wasm disabled in test");
  },
}));

const FAKE_KEY = "FAKE-TWELVE-DATA-KEY-V113";
const WEDNESDAY = Date.UTC(2026, 11, 9, 12, 0, 0); // thu Tu — vang mo cua
const SUNDAY = Date.UTC(2026, 11, 6, 12, 0, 0); // Chu nhat — vang dong cua
const THURSDAY = Date.UTC(2026, 11, 10, 12, 0, 0); // thu Nam — ngay ledger moi (sau test vuot han)
// Body loi 404 that cua Twelve Data (probe P0, R4 03/12): bac chi co tu goi Grow.
const TWELVE_DATA_PLAN_404_BODY = {
  code: 404,
  message:
    "This symbol is available starting with the Grow or Venture plan. Consider upgrading now at https://twelvedata.com/pricing",
  status: "error",
};
// CAUTION: phai nhay thoi gian TIEN (Chu nhat 06/12 -> Thu Tu 09/12).
// Nhay nguoc (ve 02/12) lam CreditQueue.refill() ket vi elapsed <= 0:
// bucket 8 token dung het sau 8 lan fetch -> poll sau cho token mai,
// silverPollInFlight ket true -> moi poll sau deu bi chan.

function jsonResponse(status: number, body: unknown, retryAfter?: string): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) => (name === "Retry-After" ? (retryAfter ?? null) : null),
    },
    json: async () => body,
  } as unknown as Response;
}

function quoteOk(): Response {
  const nowSec = Math.floor(Date.now() / 1000);
  return jsonResponse(200, {
    symbol: "XAG/USD",
    close: "3725.10",
    timestamp: nowSec,
    datetime: "2026-12-09 12:00:00",
  });
}

const originalWindowDesc = Object.getOwnPropertyDescriptor(globalThis, "window");

function mockTauriWindow(): void {
  Object.defineProperty(globalThis, "window", {
    value: { __TAURI_INTERNALS__: {} },
    configurable: true,
    writable: true,
  });
}

function restoreWindow(): void {
  if (originalWindowDesc) {
    Object.defineProperty(globalThis, "window", originalWindowDesc);
  } else {
    delete (globalThis as { window?: unknown }).window;
  }
}

describe("engine V11-3 — pollSilver (D-33)", () => {
  let engine: EngineHandle;
  let quoteCalls = 0;
  let fetchHandler: (url: string) => Promise<Response> = async () => quoteOk();
  let ingestTickSpy: MockInstance<MarketDataHub["ingestTick"]>;
  let startSpy: MockInstance<MarketDataHub["start"]>;

  beforeAll(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(SUNDAY);
    mockTauriWindow();
    vi.stubGlobal("fetch", (url: unknown) => {
      const u = String(url);
      if (u.includes("/quote")) quoteCalls++;
      return fetchHandler(u);
    });
    await getCredentialStore().set("twelvedata", FAKE_KEY);
    // Cell mac dinh la XAUUSD — doi sang XAGUSD truoc khi tao engine.
    useAppStore.getState().setCellSymbol("c1", "XAGUSD");
    engine = createEngine();
    // hub.start that se goi mang (connect/serverTime/history) — spy de
    // khong goi mang; startSymbol van set running + provider that.
    startSpy = vi.spyOn(engine.hub, "start").mockImplementation(async () => undefined);
    ingestTickSpy = vi.spyOn(engine.hub, "ingestTick");
    await vi.advanceTimersByTimeAsync(100);
  });

  afterAll(async () => {
    engine.dispose();
    await getCredentialStore()
      .delete("twelvedata")
      .catch(() => undefined);
    restoreWindow();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("thi truong dong (Chu nhat) -> khong poll", async () => {
    await vi.advanceTimersByTimeAsync(5000);
    expect(quoteCalls).toBe(0);
    expect(engine.hub.creditUsage().used).toBe(0);
  });

  it("thi truong mo -> poll lan dau: 1 call /quote, ingestTick + ledger +1", async () => {
    vi.setSystemTime(WEDNESDAY);
    await vi.advanceTimersByTimeAsync(1000);
    expect(quoteCalls).toBe(1);
    expect(ingestTickSpy).toHaveBeenCalledTimes(1);
    const tick = ingestTickSpy.mock.calls[0]?.[1];
    expect(tick?.symbol).toBe("XAGUSD");
    expect(tick?.last).toBe(3725.1);
    expect(engine.hub.creditUsage().used).toBe(1);
    const view = engine.buildDecisionPanelView("XAGUSD");
    expect(view.credit.silverPoll.lastPollAtMs).not.toBeNull();
    expect(view.credit.silverPoll.stoppedReason).toBe("none");
  });

  it("chua du 180s -> khong poll lai; du 180s -> poll lan 2", async () => {
    await vi.advanceTimersByTimeAsync(100_000);
    expect(quoteCalls).toBe(1);
    await vi.advanceTimersByTimeAsync(80_000);
    expect(quoteCalls).toBe(2);
    expect(engine.hub.creditUsage().used).toBe(2);
  });

  it("loi mang -> khong ghi ledger; cooldown 30s roi thu lai thanh cong", async () => {
    fetchHandler = async () => {
      throw new Error("mang loi");
    };
    await vi.advanceTimersByTimeAsync(180_000);
    // fetchJson retry 2 lan (backoff 1000ms + 2000ms): can them thoi
    // gian gia lap de retry chay xong — 1 lan poll loi = 3 call fetch.
    await vi.advanceTimersByTimeAsync(5000);
    expect(quoteCalls).toBe(2 + 3);
    expect(engine.hub.creditUsage().used).toBe(2);
    // Trong cooldown 30s: khong goi lai.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(quoteCalls).toBe(5);
    // Het cooldown: thu lai (handler da ve OK).
    fetchHandler = async () => quoteOk();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(quoteCalls).toBe(6);
    expect(engine.hub.creditUsage().used).toBe(3);
  });

  it("2 lan poll khong chong nhau (inFlight): fetch cham chi goi 1 lan", async () => {
    let resolveFetch!: (res: Response) => void;
    const deferred = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    fetchHandler = async () => deferred;
    await vi.advanceTimersByTimeAsync(180_000);
    expect(quoteCalls).toBe(7);
    // Poll dang chay (fetch chua xong): timer tiep theo khong goi them.
    await vi.advanceTimersByTimeAsync(2000);
    expect(quoteCalls).toBe(7);
    resolveFetch(quoteOk());
    await vi.advanceTimersByTimeAsync(100);
    expect(engine.hub.creditUsage().used).toBe(4);
    fetchHandler = async () => quoteOk();
  });

  it("401 -> dung poll han; 1 gio sau van khong goi lai; panel bao key loi", async () => {
    fetchHandler = async () =>
      jsonResponse(200, { code: 401, message: "Invalid API key", status: "error" });
    await vi.advanceTimersByTimeAsync(180_000);
    expect(quoteCalls).toBe(8);
    expect(engine.hub.creditUsage().used).toBe(4);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(quoteCalls).toBe(8);
    const view = engine.buildDecisionPanelView("XAGUSD");
    expect(view.credit.silverPoll.stoppedReason).toBe("key-error");
    expect(useAppStore.getState().sourceStates["XAGUSD"]?.note).toContain("Key Twelve Data lỗi");
  });

  it("nhap key moi -> poll thu lai (reset key-error)", async () => {
    await engine.refreshCredentialStatus();
    fetchHandler = async () => quoteOk();
    await vi.advanceTimersByTimeAsync(1000);
    expect(quoteCalls).toBe(9);
    expect(engine.hub.creditUsage().used).toBe(5);
  });

  it("XAGUSD chua chay -> khong poll; chay lai thi poll tiep", async () => {
    engine.stopSymbol("XAGUSD");
    await vi.advanceTimersByTimeAsync(200_000);
    expect(quoteCalls).toBe(9);
    await engine.startSymbol("XAGUSD");
    expect(startSpy).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(quoteCalls).toBe(10);
    expect(engine.hub.creditUsage().used).toBe(6);
  });

  it("vuot han credit 800 -> dung poll + panel bao exceeded", async () => {
    // Nap ledger len 800 (da dung 6): moi recordCreditUse +1.
    for (let i = 0; i < 800 - 6; i++) {
      engine.hub.recordCreditUse("twelvedata", "history", "XAUUSD");
    }
    expect(engine.hub.creditUsage().used).toBe(800);
    expect(engine.hub.creditUsage().exceeded).toBe(true);
    await vi.advanceTimersByTimeAsync(200_000);
    expect(quoteCalls).toBe(10);
    const view = engine.buildDecisionPanelView("XAGUSD");
    expect(view.credit.exceeded).toBe(true);
    expect(view.credit.silverPoll.stoppedReason).toBe("exceeded");
  });

  it("nguong stale bac = 540s (3x180s), vang giu mac dinh 10s", () => {
    expect(engine.hub.staleThresholdMs("XAGUSD")).toBe(540_000);
    expect(engine.hub.staleThresholdMs("XAUUSD")).toBe(10_000);
  });

  it("404 -> dung poll han; panel bao plan-error; note o bac chua 'goi Basic'", async () => {
    // Test "vuot han" truoc do da nap ledger ngay Thu Tu len 800 —
    // dung ma roi nhay TIEN sang Thu Nam 12:00 de ledger ngay moi ve 0,
    // chay lai ma thi poller moi chay lai duoc de do 404. (Chi nhay
    // tien, khong nhay nguoc — xem CAUTION o dau file.)
    fetchHandler = async () => jsonResponse(404, TWELVE_DATA_PLAN_404_BODY);
    engine.stopSymbol("XAGUSD");
    vi.setSystemTime(THURSDAY);
    expect(engine.hub.creditUsage().used).toBe(0);
    await engine.startSymbol("XAGUSD");
    await vi.advanceTimersByTimeAsync(1000);
    expect(quoteCalls).toBe(11);
    expect(engine.hub.creditUsage().used).toBe(0);
    const view = engine.buildDecisionPanelView("XAGUSD");
    expect(view.credit.silverPoll.stoppedReason).toBe("plan-error");
    expect(useAppStore.getState().sourceStates["XAGUSD"]?.note).toContain("gói Basic");
  });

  it("404 -> 1 gio sau khong goi lai", async () => {
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(quoteCalls).toBe(11);
    expect(engine.hub.creditUsage().used).toBe(0);
  });

  it("nhap key moi -> poll thu lai (reset plan-error)", async () => {
    await engine.refreshCredentialStatus();
    fetchHandler = async () => quoteOk();
    await vi.advanceTimersByTimeAsync(1000);
    expect(quoteCalls).toBe(12);
    expect(engine.hub.creditUsage().used).toBe(1);
    const view = engine.buildDecisionPanelView("XAGUSD");
    expect(view.credit.silverPoll.stoppedReason).toBe("none");
  });

  it("404 khong nham voi 401: sau reset, 401 -> key-error", async () => {
    await engine.refreshCredentialStatus();
    fetchHandler = async () =>
      jsonResponse(200, { code: 401, message: "Invalid API key", status: "error" });
    await vi.advanceTimersByTimeAsync(180_000);
    expect(quoteCalls).toBe(13);
    expect(engine.hub.creditUsage().used).toBe(1);
    const view = engine.buildDecisionPanelView("XAGUSD");
    expect(view.credit.silverPoll.stoppedReason).toBe("key-error");
    expect(useAppStore.getState().sourceStates["XAGUSD"]?.note).toContain("Key Twelve Data lỗi");
  });
});
