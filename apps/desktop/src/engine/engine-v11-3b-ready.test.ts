import { afterAll, beforeAll, describe, expect, it, vi, type MockInstance } from "vitest";
import type {
  Candle,
  IMarketDataProvider,
  ObservableLike,
  ProviderStatus,
  Tick,
} from "@goldpulse/core";
import type { AlertRule } from "@goldpulse/alerts";
import { createEngine, type EngineHandle } from "./engine.js";
import { getCredentialStore } from "../credentials/tauriCredentialStore.js";
import { useAppStore } from "../store.js";
import { loadDemoCandles } from "./demo-data.js";

vi.mock("sql.js", () => ({
  default: async () => {
    throw new Error("sql.js wasm disabled in test");
  },
}));

/**
 * V11-3b (P1 BYOK + "Dùng ngay") — mode "ready": vàng demo khi chưa key,
 * coin live ngay; nhập/xóa key chỉ đồng bộ lại vàng/bạc (R3 §3.3, điểm rủi
 * ro nhất); cảnh báo tạm dừng trên mã demo (D-41). Toàn bộ test dùng giá
 * trị giả + fetch mock — không gọi mạng, không dùng key thật.
 */
const FAKE_KEY = "FAKE-TWELVE-DATA-KEY-V113B";
const T0 = Date.UTC(2026, 11, 2, 6, 0, 0); // thứ Tư 02/12/2026 06:00 UTC — vàng mở cửa
const COIN_TICK_TS = T0;

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
  } as unknown as Response;
}

function mockTauriWindow(): void {
  Object.defineProperty(globalThis, "window", {
    value: { __TAURI_INTERNALS__: {} },
    configurable: true,
    writable: true,
  });
}

function restoreWindow(): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).window;
}

/** Fake provider kiểu Binance: chỉ để start thật BTCUSDT trên hub (không mạng). */
class FakeBinanceProvider implements IMarketDataProvider {
  readonly id = "binance";
  get status$(): ObservableLike<ProviderStatus> {
    return { subscribe: () => () => undefined };
  }
  async symbols(): Promise<string[]> {
    return ["BTCUSDT"];
  }
  async connect(): Promise<void> {}
  subscribe(_symbols: string[], _onTick: (t: Tick) => void): () => void {
    return () => undefined;
  }
  async history(): Promise<Candle[]> {
    return [];
  }
  async serverTime(): Promise<number> {
    return Date.now();
  }
}

let engine: EngineHandle;
let startSpy: MockInstance;
let twelveDataCalls = 0;
let coinCandlesBefore = -1;
let coinLastTickBefore: number | null = null;
let startSpy2: MockInstance;
let stopSpy: MockInstance;

beforeAll(async () => {
  vi.useFakeTimers();
  mockTauriWindow();
  vi.stubGlobal("fetch", (async (url: string) => {
    if (String(url).includes("twelvedata")) twelveDataCalls++;
    return jsonResponse(404, {});
  }) as unknown as typeof fetch);
  // "Moi" CredentialStore TRUOC khi tao engine (nhu poll-silver test):
  // LazyCredentialStore xac minh backend o lan dung dau tien (dynamic
  // import @tauri-apps/api/core + invoke) — neu de engine goi get() dau
  // tien thi syncNow/startSymbol ket o do, sync dau khong chay.
  await getCredentialStore()
    .delete("twelvedata")
    .catch(() => undefined);
  // Layout 2 ô: XAUUSD + BTCUSDT.
  useAppStore.getState().setLayout(2);
  engine = createEngine();
  startSpy = vi.spyOn(engine.hub, "start").mockImplementation(async () => undefined);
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

describe("V11-3b (D-40) — mode ready mac dinh tren desktop", () => {
  it("lan dau (chua key): mode ready; vang demo, coin live Binance; ledger 0 credit", () => {
    expect(useAppStore.getState().sourceMode).toBe("ready");
    // Cả 2 mã đều được start; chỉ coin live được preload.
    expect(startSpy).toHaveBeenCalledTimes(2);
    const xauCall = startSpy.mock.calls.find((c) => c[0] === "XAUUSD");
    const btcCall = startSpy.mock.calls.find((c) => c[0] === "BTCUSDT");
    expect(xauCall?.[1].id).toBe("memory-replay");
    expect(btcCall?.[1].id).toBe("binance");
    expect(xauCall?.[2]).toMatchObject({ preloadHistory: false });
    expect(btcCall?.[2]).toMatchObject({ preloadHistory: true, m1Count: 5000 });
    // Nhãn nguồn theo từng mã.
    expect(engine.buildDecisionPanelView("XAUUSD").sourceLabel).toBe("Demo");
    expect(engine.buildDecisionPanelView("BTCUSDT").sourceLabel).toBe("Binance");
    // Chưa key → chưa gọi Twelve Data, ledger 0 credit (R3 §3.2).
    expect(twelveDataCalls).toBe(0);
    expect(engine.hub.creditUsage().used).toBe(0);
    // Ghi chú vàng demo + cảnh báo tạm dừng (D-41).
    const note = useAppStore.getState().sourceStates["XAUUSD"]?.note ?? "";
    expect(note).toContain("Dữ liệu mẫu (demo)");
    expect(note).toContain("Cảnh báo tạm dừng (dữ liệu demo)");
  });

  it("nhan demo chua ngay fixture lay tu CSV, khong hard-code (R3 §3.1)", () => {
    const candles = loadDemoCandles();
    const first = candles[0];
    expect(first).toBeDefined();
    const d = new Date(first!.ts);
    const expected = `${String(d.getUTCDate()).padStart(2, "0")}/${String(
      d.getUTCMonth() + 1,
    ).padStart(2, "0")}/${d.getUTCFullYear()}`;
    expect(expected).toBe("27/11/2026");
    const label = engine.demoDateLabel();
    expect(label).toContain(expected);
    expect(label).toContain("DEMO");
    expect(label).toContain("không phải giá live");
  });
});

describe("V11-3b (R3 §3.3) — doi key chi dong bo lai vang/bac", () => {
  it("luu key -> vang chuyen live, coin giu nguyen nen + lastTickAt", async () => {
    // Gieo trạng thái thật cho coin: start thật + 1 tick → có nến + lastTickAt.
    startSpy.mockRestore();
    const btcProvider = new FakeBinanceProvider();
    await engine.hub.start("BTCUSDT", btcProvider, { preloadHistory: false });
    engine.hub.ingestTick("BTCUSDT", {
      symbol: "BTCUSDT",
      last: 97000,
      ts: COIN_TICK_TS,
    });
    coinCandlesBefore = engine.candles("BTCUSDT", 1).length;
    coinLastTickBefore = engine.hub.getSourceState("BTCUSDT").lastTickAt;
    expect(coinCandlesBefore).toBeGreaterThan(0);
    expect(coinLastTickBefore).toBe(COIN_TICK_TS);

    // Từ đây lại spy để đếm start/stop (không cho engine chạm hub thật).
    startSpy2 = vi.spyOn(engine.hub, "start").mockImplementation(async () => undefined);
    stopSpy = vi.spyOn(engine.hub, "stop").mockImplementation(() => undefined);

    await getCredentialStore().set("twelvedata", FAKE_KEY);
    await engine.refreshCredentialStatus();
    await vi.advanceTimersByTimeAsync(100);

    // Chỉ vàng bị dừng + start lại; coin không bị chạm tới.
    expect(stopSpy.mock.calls.map((c) => c[0])).toEqual(["XAUUSD"]);
    const xauStarts = startSpy2.mock.calls.filter((c) => c[0] === "XAUUSD");
    expect(xauStarts).toHaveLength(1);
    expect(xauStarts[0]?.[1].id).toBe("twelvedata");
    expect(startSpy2.mock.calls.filter((c) => c[0] === "BTCUSDT")).toHaveLength(0);
    // Vàng đã live, coin vẫn live; trạng thái coin không đổi.
    expect(engine.buildDecisionPanelView("XAUUSD").sourceLabel).toBe("Twelve Data");
    expect(engine.buildDecisionPanelView("BTCUSDT").sourceLabel).toBe("Binance");
    expect(engine.candles("BTCUSDT", 1).length).toBe(coinCandlesBefore);
    expect(engine.hub.getSourceState("BTCUSDT").lastTickAt).toBe(coinLastTickBefore);
    const noteAfter = useAppStore.getState().sourceStates["XAUUSD"]?.note ?? "";
    expect(noteAfter).not.toContain("Dữ liệu mẫu (demo)");
  });

  it("xoa key -> vang roi ve demo, coin khong gian doan", async () => {
    await getCredentialStore().delete("twelvedata");
    await engine.refreshCredentialStatus();
    await vi.advanceTimersByTimeAsync(100);

    expect(stopSpy.mock.calls.map((c) => c[0])).toEqual(["XAUUSD", "XAUUSD"]);
    const xauStarts = startSpy2.mock.calls.filter((c) => c[0] === "XAUUSD");
    expect(xauStarts).toHaveLength(2);
    expect(xauStarts[1]?.[1].id).toBe("memory-replay");
    expect(startSpy2.mock.calls.filter((c) => c[0] === "BTCUSDT")).toHaveLength(0);
    expect(engine.buildDecisionPanelView("XAUUSD").sourceLabel).toBe("Demo");
    expect(engine.candles("BTCUSDT", 1).length).toBe(coinCandlesBefore);
    expect(engine.hub.getSourceState("BTCUSDT").lastTickAt).toBe(coinLastTickBefore);
    const note = useAppStore.getState().sourceStates["XAUUSD"]?.note ?? "";
    expect(note).toContain("Dữ liệu mẫu (demo)");
  });
});

describe("V11-3b (D-41) — canh bao tam dung tren ma demo", () => {
  it("tick vang demo chay that nhung rule khong PRE/CONFIRM, khong Telegram", async () => {
    // Start thật provider demo hiện tại trên hub (connect chưa từng chạy vì
    // hub.start đã bị spy trong 2 test trước) để tick chảy thật.
    const xauStarts = startSpy2.mock.calls.filter((c) => c[0] === "XAUUSD");
    // Start cuoi cung la provider demo hien tai (sau khi xoa key o test truoc).
    const demoProvider = xauStarts[xauStarts.length - 1]?.[1];
    expect(demoProvider).toBeDefined();
    startSpy2.mockRestore();
    stopSpy.mockRestore();
    await engine.hub.start("XAUUSD", demoProvider!, { preloadHistory: false });

    const rule: AlertRule = {
      id: "v113b-demo-paused",
      name: "Test — cảnh báo giá XAUUSD demo",
      enabled: true,
      symbol: "XAUUSD",
      timeframe: "M1",
      side: "BUY",
      leadTimeSec: 60,
      stabilitySec: 3,
      logic: "AND",
      conditions: [{ left: "price", op: ">=", right: 1 }],
      channels: ["popup", "telegram"],
      cooldownBars: 1,
    };
    useAppStore.getState().addAlertRule(rule);
    await vi.advanceTimersByTimeAsync(500);

    // Tick demo đã chảy (có nến) nhưng gate D-41 chặn đánh giá.
    expect(engine.candles("XAUUSD", 1).length).toBeGreaterThan(5);
    const st = useAppStore.getState();
    expect(st.alertStates[rule.id]).toBe("IDLE");
    expect(st.alertLog.filter((e) => e.ruleId === rule.id)).toHaveLength(0);
    expect(st.activeAlerts.filter((e) => e.ruleId === rule.id)).toHaveLength(0);
    expect(st.sourceStates["XAUUSD"]?.note).toContain("Cảnh báo tạm dừng (dữ liệu demo)");
  });
});

describe("V11-3b — chuyen mode khong mat rule", () => {
  it("demo <-> ready giu nguyen danh sach rule (spec §5 muc 10)", async () => {
    vi.spyOn(engine.hub, "start").mockImplementation(async () => undefined);
    const rulesBefore = useAppStore.getState().rules.map((r) => r.id);
    expect(rulesBefore).toContain("v113b-demo-paused");

    await engine.setSourceMode("demo");
    expect(useAppStore.getState().sourceMode).toBe("demo");
    expect(useAppStore.getState().rules.map((r) => r.id)).toEqual(rulesBefore);

    await engine.setSourceMode("ready");
    expect(useAppStore.getState().sourceMode).toBe("ready");
    expect(useAppStore.getState().rules.map((r) => r.id)).toEqual(rulesBefore);
  });
});
