/**
 * V11-5 §9 (bước 7, PR4) — Scanner: quét 10 mã ≤ 2s, 0 credit/lượt,
 * gating Pro ≤8 / VIP 10, scan list Settings JSON, demo bị bỏ qua.
 *
 * Test thật (không đoán):
 * - Perf: 10 mã × 5.000 nến M1 tổng hợp, deps THẬT (DecisionService qua
 *   adapter) → tookMs < 2.000 ms + quyết định lặp lại giống nhau.
 * - 0 credit: Hub thật + ReplayProvider thật (1 ngày XAUUSD) + ledger
 *   bật → credit dùng trước/sau sweep không đổi, provider.history không
 *   được gọi thêm.
 * - Tích hợp thật: fixture 45 ngày, entry M15 → INSUFFICIENT_DATA
 *   (warm-up H4 600 nến không đạt — 45 ngày chỉ có 270 nến H4; hành vi
 *   trung thực, KHÔNG nới warm-up) + dữ liệu tổng hợp đủ warm-up →
 *   điểm thật (không null) + quyết định xác định.
 * - Gating + scan list + demo: stub evaluator (chỉ kiểm mapping/cắt
 *   giới hạn — không phụ thuộc DecisionService).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CandleAggregator,
  EventBus,
  InMemoryCreditUsageStore,
  MarketDataHub,
  ServerClock,
  type Candle,
} from "@goldpulse/core";
import { ReplayProvider } from "@goldpulse/providers";
import {
  createDefaultDecisionConfig,
  type Decision,
  type DecisionEvalOutput,
  type DecisionScoreOutput,
} from "@goldpulse/backtest";
import {
  canAddScanSymbol,
  collectScanInput,
  createRealScanDeps,
  createScannerConfig,
  handleScannerWorkerMessage,
  hubScannerDataSource,
  loadScanList,
  maxSymbolsForPlan,
  parseScanList,
  runSweepSync,
  SCANNER_MAX_SYMBOLS_PER_SWEEP,
  SCANNER_PRO_MAX_SYMBOLS,
  SCANNER_VIP_MAX_SYMBOLS,
  scanSymbol,
  ScannerService,
  type ScanDeps,
  type ScannerDataSource,
  type ScannerWorkerRequest,
  type ScanSymbolCandles,
} from "./scanner.js";

const FIXTURES = fileURLToPath(new URL("../../../../fixtures/", import.meta.url));
const MIN = 60_000;
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);

function readCsv(path: string): Candle[] {
  const raw = readFileSync(path, "utf-8");
  return raw
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "" && !l.startsWith("ts,"))
    .map((line) => {
      const [ts, o, h, l, c, v] = line.split(",").map(Number) as [
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      return { ts, o, h, l, c, v, closed: true };
    });
}

/** LCG xác định — dữ liệu tổng hợp lặp lại giống nhau mọi lần chạy. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Nến M1 tổng hợp: random walk có xu hướng + sóng (đủ cấu trúc cho chỉ báo thật). */
function synthM1(startTs: number, count: number, seed: number, startPrice: number): Candle[] {
  const rand = lcg(seed);
  const out: Candle[] = [];
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    const o = price;
    const drift = Math.sin(i / 240) * 0.35;
    const step = (rand() - 0.48) * 0.9 + drift;
    const c = o + step;
    const h = Math.max(o, c) + rand() * 0.3;
    const l = Math.min(o, c) - rand() * 0.3;
    out.push({
      ts: startTs + i * MIN,
      o,
      h,
      l,
      c,
      v: 10 + Math.floor(rand() * 90),
      closed: true,
      volumeKind: "tick",
    });
    price = c;
  }
  return out;
}

/** Nến tổng hợp thẳng theo khung (đã đóng), dùng cho test đủ warm-up. */
function synthBars(
  startTs: number,
  count: number,
  tfMs: number,
  seed: number,
  startPrice: number,
): Candle[] {
  const rand = lcg(seed);
  const out: Candle[] = [];
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    const o = price;
    const step = (rand() - 0.49) * 1.4 + Math.sin(i / 60) * 0.5;
    const c = o + step;
    out.push({
      ts: startTs + i * tfMs,
      o,
      h: Math.max(o, c) + rand() * 0.4,
      l: Math.min(o, c) - rand() * 0.4,
      c,
      v: 50,
      closed: true,
      volumeKind: "tick",
    });
    price = c;
  }
  return out;
}

function fixedScores(): DecisionScoreOutput {
  const breakdown = { trend: 80, momentum: 80, volume: 80, structure: 80, volatility: 80, mtf: 80 };
  return {
    buyScore: 80,
    sellScore: 30,
    breakdownBuy: breakdown,
    breakdownSell: breakdown,
    applicableGroups: ["trend", "momentum", "volume", "structure", "volatility", "mtf"],
    insufficientData: false,
    insufficientReason: null,
    structureBuy: { s1: true, s2: true, s3: true },
    structureSell: { s1: false, s2: false, s3: false },
    spreadFactor: 1,
  };
}

function stubOutput(
  decision: Decision,
  buyScore: number | null,
  sellScore: number | null,
  reasons: string[],
): DecisionEvalOutput {
  return {
    decision,
    candidateSide: decision === "BUY" ? "BUY" : decision === "SELL" ? "SELL" : null,
    buyScore,
    sellScore,
    regime: "UPTREND",
    reasons,
    code: null,
    plan: null,
    records: [],
    emitted: [],
  };
}

function stubDeps(
  decision: Decision,
  buyScore: number | null = 80,
  sellScore: number | null = 30,
  reasons: string[] = ["r1", "r2", "r3", "r4"],
): ScanDeps {
  const config = createDefaultDecisionConfig("scanner", "Scanner v1.2.0", 0);
  return {
    scoreFn: () => fixedScores(),
    createEvaluator: () => () => stubOutput(decision, buyScore, sellScore, reasons),
    config,
    equity: 10_000,
    riskPct: 0.005,
  };
}

function stubInput(entryCount = 300, isDemo = false): ScanSymbolCandles {
  const start = Date.UTC(2026, 10, 1, 0, 0, 0);
  return {
    entry: synthBars(start, entryCount, 15 * MIN, 7, 2600),
    htf: {
      60: synthBars(start, 600, 60 * MIN, 8, 2600),
      240: synthBars(start, 600, 240 * MIN, 9, 2600),
    },
    volumeKind: "tick",
    spread: null,
    isDemo,
  };
}

describe("parseScanList (Settings JSON — O-V11-5-3)", () => {
  it("chuẩn hóa: viết hoa, bỏ rỗng/trùng, tối đa 10", () => {
    expect(parseScanList(["xauusd", " XAGUSD ", "", "XAUUSD", 42, null])).toEqual([
      "XAUUSD",
      "XAGUSD",
    ]);
    const many = Array.from({ length: 12 }, (_, i) => `S${i}`);
    expect(parseScanList(many)).toHaveLength(SCANNER_MAX_SYMBOLS_PER_SWEEP);
  });

  it("input hỏng -> []", () => {
    expect(parseScanList(undefined)).toEqual([]);
    expect(parseScanList("XAUUSD")).toEqual([]);
    expect(parseScanList(null)).toEqual([]);
  });
});

describe("loadScanList (Node: không có localStorage)", () => {
  it("trả mặc định 4 mã, không throw", () => {
    expect(loadScanList()).toEqual(["XAUUSD", "XAGUSD", "BTCUSDT", "ETHUSDT"]);
  });
});

describe("maxSymbolsForPlan (O-V11-5-4, D-64: scanner = Pro Full)", () => {
  it("Free 0 / Pro Execution 0 / Pro Full 8 / VIP 10", () => {
    expect(maxSymbolsForPlan("free")).toBe(0);
    expect(maxSymbolsForPlan("pro-execution")).toBe(0);
    expect(maxSymbolsForPlan("pro-full")).toBe(SCANNER_PRO_MAX_SYMBOLS);
    expect(maxSymbolsForPlan("vip")).toBe(SCANNER_VIP_MAX_SYMBOLS);
  });
});

describe("scanSymbol — stub evaluator (mapping + topReasons + demo/không dữ liệu)", () => {
  it("BUY + topReasons cắt tối đa 3", () => {
    const row = scanSymbol("XAUUSD", stubInput(), stubDeps("BUY"), 15, NOW);
    expect(row.decision).toBe("BUY");
    expect(row.buyScore).toBe(80);
    expect(row.sellScore).toBe(30);
    expect(row.topReasons).toEqual(["r1", "r2", "r3"]);
    expect(row.hasData).toBe(true);
    expect(row.note).toBeNull();
  });

  it("demo -> INSUFFICIENT_DATA + ghi chú, không gọi evaluator", () => {
    let calls = 0;
    const deps = stubDeps("BUY");
    const counting = {
      ...deps,
      createEvaluator: () => {
        calls++;
        return deps.createEvaluator();
      },
    };
    const row = scanSymbol("XAUUSD", stubInput(300, true), counting, 15, NOW);
    expect(row.decision).toBe("INSUFFICIENT_DATA");
    expect(row.hasData).toBe(false);
    expect(row.note).toBe("demo — không quét");
    expect(calls).toBe(0);
  });

  it("không có nến -> INSUFFICIENT_DATA + 'chưa có dữ liệu'", () => {
    const input: ScanSymbolCandles = {
      entry: [],
      htf: {},
      volumeKind: "tick",
      spread: null,
      isDemo: false,
    };
    const row = scanSymbol("XAUUSD", input, stubDeps("BUY"), 15, NOW);
    expect(row.decision).toBe("INSUFFICIENT_DATA");
    expect(row.hasData).toBe(false);
    expect(row.note).toBe("chưa có dữ liệu");
  });
});

describe("runSweepSync — gating cắt cứng (O-V11-5-4)", () => {
  const symbols = Array.from({ length: 10 }, (_, i) => `S${i}`);
  const collected: Record<string, ScanSymbolCandles> = {};
  for (const s of symbols) collected[s] = stubInput();

  it("Pro: quét 8, mã thứ 9-10 bị bỏ qua + ghi rõ", () => {
    const result = runSweepSync({
      symbols,
      collected,
      maxSymbols: SCANNER_PRO_MAX_SYMBOLS,
      deps: stubDeps("WAIT", 40, 40, ["cho"]),
      nowMs: NOW,
    });
    expect(result.rows).toHaveLength(8);
    expect(result.symbolsScanned).toBe(8);
    expect(result.skippedSymbols).toHaveLength(2);
    expect(result.skippedSymbols[0]?.symbol).toBe("S8");
    expect(result.skippedSymbols[1]?.symbol).toBe("S9");
    expect(result.skippedSymbols[0]?.reason).toContain("8");
  });

  it("VIP: quét đủ 10, không bỏ qua", () => {
    const result = runSweepSync({
      symbols,
      collected,
      maxSymbols: SCANNER_VIP_MAX_SYMBOLS,
      deps: stubDeps("WAIT", 40, 40, ["cho"]),
      nowMs: NOW,
    });
    expect(result.rows).toHaveLength(10);
    expect(result.skippedSymbols).toHaveLength(0);
  });

  it("Free (maxSymbols 0): không quét mã nào, tất cả bị bỏ qua", () => {
    const result = runSweepSync({
      symbols,
      collected,
      maxSymbols: 0,
      deps: stubDeps("WAIT", 40, 40, ["cho"]),
      nowMs: NOW,
    });
    expect(result.rows).toHaveLength(0);
    expect(result.skippedSymbols).toHaveLength(10);
  });
});

describe("collectScanInput — chỉ nến đã đóng", () => {
  it("lọc nến đang chạy (closed=false) khỏi entry", () => {
    const entry = synthBars(Date.UTC(2026, 10, 1), 10, 15 * MIN, 3, 2600);
    const running: Candle = {
      ts: entry[entry.length - 1]!.ts + 15 * MIN,
      o: 2600,
      h: 2601,
      l: 2599,
      c: 2600.5,
      v: 5,
      closed: false,
      volumeKind: "tick",
    };
    const source: ScannerDataSource = {
      candles: () => [...entry, running],
      htfCandles: () => [],
      isDemoSymbol: () => false,
      spread: () => null,
    };
    const collected = collectScanInput(source, ["XAUUSD"], 15);
    expect(collected["XAUUSD"]?.entry).toHaveLength(10);
    expect(collected["XAUUSD"]?.entry[9]?.ts).toBe(entry[9]?.ts);
  });
});

describe("handleScannerWorkerMessage — worker handler thuần", () => {
  it("quét qua handler, viaWorker=true, message hỏng -> throw", () => {
    const result = handleScannerWorkerMessage({
      type: "scan",
      symbols: ["XAUUSD"],
      entryTfMinutes: 15,
      maxSymbols: 10,
      collected: { XAUUSD: stubInput() },
      nowMs: NOW,
    });
    expect(result.viaWorker).toBe(true);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.symbol).toBe("XAUUSD");
    expect(() => handleScannerWorkerMessage({ type: "bogus" } as never)).toThrow(
      "[scanner] Message worker không hợp lệ",
    );
  });
});

describe("ScannerService.scanNowSync — tích hợp thật (deps DecisionService)", () => {
  it("45 ngày fixture, entry M15 -> INSUFFICIENT_DATA (warm-up H4 chưa đủ — hành vi trung thực)", () => {
    const m1 = readCsv(`${FIXTURES}xauusd_m1_45d.csv`);
    expect(m1.length).toBeGreaterThan(60000);
    const entry = CandleAggregator.aggregate(m1, 15);
    const h1 = CandleAggregator.aggregate(m1, 60);
    const h4 = CandleAggregator.aggregate(m1, 240);
    // Fixture 45 ngày chỉ có ~270 nến H4 < 600 warm-up — M15 không đủ dữ liệu.
    expect(h4.length).toBeLessThan(600);
    const source: ScannerDataSource = {
      candles: (symbol) => (symbol === "XAUUSD" ? entry : []),
      htfCandles: (_symbol, tf) => (tf === "H1" ? h1 : h4),
      isDemoSymbol: () => false,
      spread: () => null,
    };
    const service = new ScannerService({
      dataSource: source,
      nowMs: () => NOW,
    });
    const result = service.scanNowSync(["XAUUSD"], 10);
    const row = result.rows[0];
    expect(row?.decision).toBe("INSUFFICIENT_DATA");
    expect(row?.hasData).toBe(true);
    expect(row?.note).not.toBeNull();
    expect(result.tookMs).toBeLessThan(2000);
    service.dispose();
  });

  it("dữ liệu tổng hợp đủ warm-up (600 H1 + 600 H4) -> điểm thật, quyết định xác định", () => {
    const end = Date.UTC(2026, 11, 5, 12, 0, 0);
    const m15 = synthBars(end - 300 * 15 * MIN, 300, 15 * MIN, 11, 2600);
    const h1 = synthBars(end - 700 * 60 * MIN, 700, 60 * MIN, 12, 2600);
    const h4 = synthBars(end - 650 * 240 * MIN, 650, 240 * MIN, 13, 2600);
    const source: ScannerDataSource = {
      candles: () => m15,
      htfCandles: (_s, tf) => (tf === "H1" ? h1 : h4),
      isDemoSymbol: () => false,
      spread: () => null,
    };
    const service = new ScannerService({
      dataSource: source,
      nowMs: () => NOW,
    });
    const first = service.scanNowSync(["XAUUSD"], 10);
    const second = service.scanNowSync(["XAUUSD"], 10);
    const row = first.rows[0];
    expect(row).toBeDefined();
    // Warm-up đủ -> ScoreCalculator chạy thật: điểm không null.
    expect(row?.buyScore).not.toBeNull();
    expect(row?.sellScore).not.toBeNull();
    expect(Number.isFinite(row?.buyScore ?? Number.NaN)).toBe(true);
    expect(Number.isFinite(row?.sellScore ?? Number.NaN)).toBe(true);
    expect(row?.hasData).toBe(true);
    // Xác định: 2 lần quét giống nhau (cùng quyết định + điểm).
    expect(second.rows[0]?.decision).toBe(row?.decision);
    expect(second.rows[0]?.buyScore).toBe(row?.buyScore);
    expect(second.rows[0]?.sellScore).toBe(row?.sellScore);
    service.dispose();
  });
});

describe("TC-35 — hiệu năng: 10 mã ≤ 2s/lượt (deps thật)", () => {
  it("10 mã × 5.000 nến M1 tổng hợp, sweep < 2.000 ms, kết quả xác định", () => {
    const symbols = Array.from({ length: 10 }, (_, i) => `SYM${i}`);
    const start = Date.UTC(2026, 10, 1, 0, 0, 0);
    const m1BySymbol: Record<string, Candle[]> = {};
    for (const [i, s] of symbols.entries()) {
      m1BySymbol[s] = synthM1(start, 5000, 100 + i, 2600 + i * 10);
    }
    const source: ScannerDataSource = {
      candles: (symbol, tf) => {
        const m1 = m1BySymbol[symbol] ?? [];
        return CandleAggregator.aggregate(m1, tf);
      },
      htfCandles: (symbol, tf) => {
        const m1 = m1BySymbol[symbol] ?? [];
        return CandleAggregator.aggregate(m1, tf === "H1" ? 60 : 240);
      },
      isDemoSymbol: () => false,
      spread: () => null,
    };
    const service = new ScannerService({
      dataSource: source,
      nowMs: () => NOW,
    });
    const first = service.scanNowSync(symbols, 10);
    const second = service.scanNowSync(symbols, 10);
    expect(first.rows).toHaveLength(10);
    expect(first.tookMs).toBeLessThan(2000);
    // Số đo thật (máy CI/dev sẽ khác): lần chạy 05/12 ~205ms — ghi vào ADR mục PR4.
    // Xác định: 2 lượt quét cho cùng quyết định + điểm từng mã.
    for (let i = 0; i < 10; i++) {
      expect(second.rows[i]?.decision).toBe(first.rows[i]?.decision);
      expect(second.rows[i]?.buyScore).toBe(first.rows[i]?.buyScore);
      expect(second.rows[i]?.sellScore).toBe(first.rows[i]?.sellScore);
    }
    service.dispose();
  });
});

describe("0 credit/lượt — Hub thật + ReplayProvider thật + ledger bật", () => {
  it("sweep không tăng credit dùng, không gọi provider.history thêm", async () => {
    const bus = new EventBus();
    const clock = new ServerClock();
    const store = new InMemoryCreditUsageStore();
    const hub = new MarketDataHub(bus, clock, {
      preloadHistory: false,
      creditUsageStore: store,
    });
    let historyCalls = 0;
    class CountingReplayProvider extends ReplayProvider {
      override async history(
        symbol: string,
        tf: "1m",
        from: number,
        to: number,
      ): Promise<Candle[]> {
        historyCalls++;
        return super.history(symbol, tf, from, to);
      }
    }
    const replay = new CountingReplayProvider(`${FIXTURES}xauusd_m1_1day.csv`, "XAUUSD", 0, {
      ohlcTicks: true,
    });
    await hub.start("XAUUSD", replay);
    // Replay tốc độ 0: 1440 tick phát đồng bộ trong subscribe().
    expect(hub.candles("XAUUSD", 15).length).toBeGreaterThan(0);

    const source = hubScannerDataSource(hub, () => false);
    const service = new ScannerService({
      dataSource: source,
      nowMs: () => NOW,
    });
    const beforeUsed = hub.creditUsage().used;
    const beforeHistory = historyCalls;
    const result = service.scanNowSync(["XAUUSD"], 10);
    expect(result.rows).toHaveLength(1);
    // 0 credit/lượt: sweep không gọi provider, không tốn credit.
    expect(hub.creditUsage().used).toBe(beforeUsed);
    expect(historyCalls).toBe(beforeHistory);
    await hub.stop("XAUUSD");
    service.dispose();
  });
});

describe("createScannerConfig", () => {
  it("version v1.2.0, createdAt cố định 0", () => {
    const config = createScannerConfig();
    expect(config.version).toBe("v1.2.0");
    expect(config.createdAt).toBe(0);
  });

  it("createRealScanDeps dùng cùng config version", () => {
    const deps = createRealScanDeps();
    expect(deps.config.version).toBe("v1.2.0");
    expect(deps.equity).toBe(10_000);
    expect(deps.riskPct).toBe(0.005);
  });
});

describe("canAddScanSymbol — chan them ma thu 9 o panel (L-02 QC PR4)", () => {
  it("Pro (max 8): 7 ma them duoc, 8 ma khong them duoc", () => {
    expect(canAddScanSymbol(7, SCANNER_PRO_MAX_SYMBOLS)).toBe(true);
    expect(canAddScanSymbol(8, SCANNER_PRO_MAX_SYMBOLS)).toBe(false);
    expect(canAddScanSymbol(9, SCANNER_PRO_MAX_SYMBOLS)).toBe(false);
  });

  it("VIP (max 10): 9 ma them duoc, 10 ma khong them duoc", () => {
    expect(canAddScanSymbol(9, SCANNER_VIP_MAX_SYMBOLS)).toBe(true);
    expect(canAddScanSymbol(10, SCANNER_VIP_MAX_SYMBOLS)).toBe(false);
  });

  it("Free (max 0): khong them duoc ma nao; tran cung 10 ma/luot", () => {
    expect(canAddScanSymbol(0, 0)).toBe(false);
    expect(canAddScanSymbol(10, 99)).toBe(false);
    expect(canAddScanSymbol(9, 99)).toBe(true);
  });
});

/**
 * Fake Worker toi thieu cho ScannerService.scanNow (L-01 QC PR4):
 * postMessage -> tinh ket qua bang handleScannerWorkerMessage that ->
 * dispatch message event bat dong bo; shouldDie() = true -> dispatch
 * error event (mo phong Worker chet). Chi cai dat be mat service dung
 * (add/removeEventListener, postMessage, terminate).
 */
class FakeScannerWorker {
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  constructor(private readonly shouldDie: () => boolean) {}

  addEventListener(type: string, fn: (event: unknown) => void): void {
    let set = this.listeners.get(type);
    if (set === undefined) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  postMessage(request: ScannerWorkerRequest): void {
    queueMicrotask(() => {
      if (this.shouldDie()) {
        for (const fn of this.listeners.get("error") ?? []) {
          fn({ message: "fake worker died" });
        }
        return;
      }
      const result = handleScannerWorkerMessage(request);
      for (const fn of this.listeners.get("message") ?? []) {
        fn({ data: { type: "result", result } });
      }
    });
  }

  terminate(): void {
    // no-op
  }
}

/** Du lieu tong hop du warm-up (600 H1 + 600 H4) — nhu test scanNowSync. */
function warmScannerSource(): ScannerDataSource {
  const end = Date.UTC(2026, 11, 5, 12, 0, 0);
  const m15 = synthBars(end - 300 * 15 * MIN, 300, 15 * MIN, 11, 2600);
  const h1 = synthBars(end - 700 * 60 * MIN, 700, 60 * MIN, 12, 2600);
  const h4 = synthBars(end - 650 * 240 * MIN, 650, 240 * MIN, 13, 2600);
  return {
    candles: () => m15,
    htfCandles: (_s, tf) => (tf === "H1" ? h1 : h4),
    isDemoSymbol: () => false,
    spread: () => null,
  };
}

describe("ScannerService.scanNow — Worker bat dong bo (L-01 QC PR4)", () => {
  it("Worker song: ket qua qua Worker, viaWorker=true, diem giong sync", async () => {
    const service = new ScannerService({
      dataSource: warmScannerSource(),
      createWorker: () => new FakeScannerWorker(() => false) as unknown as Worker,
      nowMs: () => NOW,
    });
    const viaWorker = await service.scanNow(["XAUUSD"], 10);
    const sync = service.scanNowSync(["XAUUSD"], 10);
    expect(viaWorker.rows).toHaveLength(1);
    expect(viaWorker.viaWorker).toBe(true);
    expect(viaWorker.error).toBeNull();
    expect(viaWorker.rows[0]?.decision).toBe(sync.rows[0]?.decision);
    expect(viaWorker.rows[0]?.buyScore).toBe(sync.rows[0]?.buyScore);
    expect(viaWorker.rows[0]?.sellScore).toBe(sync.rows[0]?.sellScore);
    service.dispose();
  });

  it("Worker chet 1 lan: tao lai 1 lan + thu lai thanh cong (factory goi 2 lan)", async () => {
    let created = 0;
    let died = false;
    const service = new ScannerService({
      dataSource: warmScannerSource(),
      createWorker: () => {
        created += 1;
        return new FakeScannerWorker(() => {
          if (!died) {
            died = true;
            return true;
          }
          return false;
        }) as unknown as Worker;
      },
      nowMs: () => NOW,
    });
    const result = await service.scanNow(["XAUUSD"], 10);
    expect(created).toBe(2);
    expect(result.rows).toHaveLength(1);
    expect(result.viaWorker).toBe(true);
    expect(result.error).toBeNull();
    service.dispose();
  });

  it("Worker chet ca 2 lan: tra ket qua loi, khong throw", async () => {
    const service = new ScannerService({
      dataSource: warmScannerSource(),
      createWorker: () => new FakeScannerWorker(() => true) as unknown as Worker,
      nowMs: () => NOW,
    });
    const result = await service.scanNow(["XAUUSD"], 10);
    expect(result.rows).toHaveLength(0);
    expect(result.symbolsScanned).toBe(0);
    expect(result.error).not.toBeNull();
    service.dispose();
  });

  it("Khong tao duoc Worker: chay dong bo, viaWorker=false, ket qua day du", async () => {
    const service = new ScannerService({
      dataSource: warmScannerSource(),
      createWorker: () => {
        throw new Error("Worker not supported");
      },
      nowMs: () => NOW,
    });
    const result = await service.scanNow(["XAUUSD"], 10);
    expect(result.rows).toHaveLength(1);
    expect(result.viaWorker).toBe(false);
    expect(result.error).toBeNull();
    service.dispose();
  });
});
