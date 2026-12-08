/**
 * Scanner — V11-5 §9 (bước 7, PR4).
 *
 * Quét tối đa 10 mã/lượt trong Worker riêng, chỉ đọc nến đã có trong
 * Hub (0 credit/lượt — bằng cấu trúc, không bằng kỷ luật): service chỉ
 * gọi `dataSource.candles()` / `htfCandles()` (đọc bộ nhớ), không có
 * đường code nào từ Scanner tới provider (không history(), không
 * subscribe()). Symbol chưa có nến trong Hub → dòng "chưa có dữ liệu",
 * KHÔNG fetch bù.
 *
 * Mỗi mã: lấy nến entry M15 đã đóng + HTF H1/H4 đã đóng tới nến đóng
 * gần nhất → DecisionIndicatorBuilder (chỉ báo thật) → ScoreFn (C1) →
 * DecisionEvaluator (Gate 9 cổng + máy trạng thái ở mức nến đóng, cùng
 * 1 DecisionService với realtime) → 1 dòng kết quả: quyết định hiện
 * tại tại nến đóng (BUY/SELL/WAIT/NO_TRADE/INSUFFICIENT_DATA) + điểm +
 * regime + tối đa 3 lý do chính. Scanner KHÔNG phát PRE/CONFIRM, không
 * mở lệnh, không lưu DB (kết quả chỉ giữ trong bộ nhớ).
 *
 * Lệch so với thiết kế §9.2 (ghi ADR-0053 mục PR4): HTF đọc từ
 * `hub.htfCandles` (kho HTF bền) thay vì `hub.candles(60/240)` (gộp
 * từ M1). `hub.candles` cho HTF bị giới hạn bởi cửa sổ M1 (~5.000 nến
 * → ~21 nến H4) nên warm-up 600 nến H4 không bao giờ đạt — scanner sẽ
 * mãi INSUFFICIENT_DATA. Cổng warm-up của realtime
 * (`hub.warmupStatus`) đếm đúng kho HTF này, nên scanner dùng cùng
 * nguồn với realtime. Nến entry vẫn từ `hub.candles(symbol, 15)`.
 *
 * Khung vào lệnh của scanner: M15 cố định (thiết kế không chốt; M15 là
 * khung vào lệnh chuẩn của Decision Engine — V11-4b/TC-36; MTF setup H1
 * + trend H4). Gating: canUse("scanner.realtime") ở panel; service chỉ
 * cắt cứng theo maxSymbols (Pro 8 / VIP 10 — O-V11-5-4 đã chốt).
 *
 * Worker: `apps/desktop/src/workers/scanner.worker.ts` (Vite bundle
 * `new Worker(new URL(...), {type:"module"})` — không cần sửa
 * vite.config). Worker chết/lỗi → service tạo lại 1 lần + thử lại;
 * vẫn lỗi → trả kết quả kèm `error` (UI hiện lỗi, không crash app).
 * Không tạo được Worker (môi trường không hỗ trợ) → chạy đồng bộ
 * trên luồng chính, kết quả ghi `viaWorker: false`.
 *
 * Không hard-code key; không ghi key vào log. Điểm số không phải xác
 * suất thắng — panel không dùng từ cấm, kèm dòng "Không phải khuyến
 * nghị đầu tư."
 */

import type { Candle, MarketDataHub } from "@goldpulse/core";
import type { Plan } from "@goldpulse/licensing";
import { mtfRequiredTimeframes } from "@goldpulse/mtf";
import {
  DecisionIndicatorBuilder,
  createDefaultDecisionConfig,
  decisionWeightsOf,
  type Decision,
  type DecisionConfig,
  type DecisionEvalInput,
  type DecisionEvaluator,
  type DecisionVolumeKind,
  type Regime,
  type ScoreFn,
} from "@goldpulse/backtest";
import { createRealScoreFn, RealDecisionEvaluator } from "./decision-backtest-adapter.js";

/** Khung vào lệnh của scanner (phút) — M15 cố định (xem header). */
export const SCANNER_ENTRY_TF_MINUTES = 15;
/** Số mã tối đa 1 lượt quét (giới hạn hiệu năng TC-35). */
export const SCANNER_MAX_SYMBOLS_PER_SWEEP = 10;
/** Pro tối đa 8 mã/lượt (O-V11-5-4 đã chốt). */
export const SCANNER_PRO_MAX_SYMBOLS = 8;
/** VIP tối đa 10 mã/lượt (O-V11-5-4: "VIP không giới hạn" = số lượt quét). */
export const SCANNER_VIP_MAX_SYMBOLS = 10;
/** Danh sách quét mặc định (O-V11-5-3): 4 mã app đã subscribe sẵn. */
export const DEFAULT_SCAN_LIST: readonly string[] = ["XAUUSD", "XAGUSD", "BTCUSDT", "ETHUSDT"];
/** Key localStorage lưu danh sách quét (JSON) — O-V11-5-3. */
export const SCAN_LIST_STORAGE_KEY = "goldpulse.scanner.scanlist.v1";
/** Vốn + % rủi ro mặc định khi đánh giá plan (paper D-2) — scanner chỉ hiển thị quyết định, không đặt lệnh. */
export const SCANNER_DEFAULT_EQUITY = 10_000;
export const SCANNER_DEFAULT_RISK_PCT = 0.005;

/** 1 dòng kết quả quét cho 1 mã (§9.2). */
export interface ScannerRow {
  symbol: string;
  decision: Decision;
  buyScore: number | null;
  sellScore: number | null;
  regime: Regime | null;
  /** Tối đa 3 lý do chính từ reasons_json. */
  topReasons: string[];
  /** false khi chưa có nến / mã demo (không quét). */
  hasData: boolean;
  /** Epoch ms lúc quét mã này. */
  scannedAt: number;
  /** Ghi chú trạng thái ("demo — không quét" / "chưa có dữ liệu" / lý do chưa đủ dữ liệu / null). */
  note: string | null;
}

/** Mã bị bỏ qua khỏi lượt quét (vượt giới hạn gói). */
export interface ScannerSkippedSymbol {
  symbol: string;
  reason: string;
}

/** Kết quả 1 lượt quét. */
export interface ScannerSweepResult {
  rows: ScannerRow[];
  skippedSymbols: ScannerSkippedSymbol[];
  symbolsRequested: number;
  symbolsScanned: number;
  /** Thời gian tính toán (ms) — cổng TC-35: 10 mã ≤ 2.000 ms. */
  tookMs: number;
  scannedAt: number;
  /** false khi chạy đồng bộ (Worker không tạo được). */
  viaWorker: boolean;
  entryTimeframeMinutes: number;
  configVersion: string;
  /** Lỗi Worker (null khi quét thành công). */
  error: string | null;
}

/**
 * Nguồn dữ liệu duy nhất Scanner được chạm — CHỈ đọc bộ nhớ Hub.
 * Interface này là ranh giới 0-credit: service không có đường nào tới
 * provider (không history/subscribe), nên sweep không thể tốn credit.
 */
export interface ScannerDataSource {
  /** Nến (gộp từ M1) — bản sao, gồm cả nến đang chạy (lọc closed ở caller). */
  candles(symbol: string, timeframeMinutes: number): Candle[];
  /** Nến HTF đã đóng từ kho HTF bền (provider/seed + tích lũy). */
  htfCandles(symbol: string, tf: "H1" | "H4" | "D1"): Candle[];
  /** true khi mã đang ở chế độ demo — scanner bỏ qua (§9.2, D-36/D-41). */
  isDemoSymbol(symbol: string): boolean;
  /** Spread hiện tại (đơn vị giá); null = không có dữ liệu (D-21). */
  spread(symbol: string): number | null;
}

/** Nến đã thu thập cho 1 mã (sẵn sàng quét — dùng chung cho sync + worker). */
export interface ScanSymbolCandles {
  /** Nến entry đã đóng (M15), sắp theo ts. */
  entry: readonly Candle[];
  /** Nến HTF đã đóng theo phút (60/240) — map từ mtfRequiredTimeframes. */
  htf: Readonly<Record<number, readonly Candle[]>>;
  volumeKind: DecisionVolumeKind;
  spread: number | null;
  isDemo: boolean;
}

/** Deps đánh giá 1 mã (inject để test dùng stub; thật = DecisionService). */
export interface ScanDeps {
  scoreFn: ScoreFn;
  /** Mỗi mã 1 evaluator mới (DecisionService mới — không rò trạng thái qua mã khác). */
  createEvaluator: () => DecisionEvaluator;
  config: DecisionConfig;
  equity: number;
  riskPct: number;
}

/** Config quyết định mặc định v1.2.0 của scanner (createdAt cố định để config đồng nhất mọi lần quét). */
export function createScannerConfig(): DecisionConfig {
  return createDefaultDecisionConfig("scanner", "Scanner v1.2.0", 0);
}

/** Deps thật: ScoreCalculator + DecisionService (cùng 1 engine với realtime). */
export function createRealScanDeps(): ScanDeps {
  const config = createScannerConfig();
  return {
    scoreFn: createRealScoreFn(),
    createEvaluator: () => {
      const evaluator = new RealDecisionEvaluator(config);
      return (input: DecisionEvalInput) => evaluator.evaluate(input);
    },
    config,
    equity: SCANNER_DEFAULT_EQUITY,
    riskPct: SCANNER_DEFAULT_RISK_PCT,
  };
}

/** Số mã tối đa 1 lượt theo gói (O-V11-5-4). Free = 0 (khóa). D-64: scanner.realtime là tính năng Pro Full — Pro Execution = 0. */
export function maxSymbolsForPlan(plan: Plan): number {
  if (plan === "pro-full") return SCANNER_PRO_MAX_SYMBOLS;
  if (plan === "vip") return SCANNER_VIP_MAX_SYMBOLS;
  return 0;
}

/**
 * Panel co them duoc ma vao danh sach quet khong (L-02 QC PR4) —
 * chan cung o UI: so ma hien co < min(maxSymbols theo goi, 10).
 * Cat cung o service (runSweepSync) van la phong tuyen cuoi khi
 * danh sach vuot gioi han bang cach khac (vd. sua Settings JSON).
 */
export function canAddScanSymbol(currentCount: number, maxSymbols: number): boolean {
  return currentCount < Math.min(maxSymbols, SCANNER_MAX_SYMBOLS_PER_SWEEP);
}

/**
 * Chuẩn hóa danh sách quét từ JSON (Settings): mảng chuỗi, viết hoa,
 * bỏ rỗng/trùng/không hợp lệ, tối đa 10 mã. Input hỏng → [].
 */
export function parseScanList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const symbol = item.trim().toUpperCase();
    if (symbol === "" || out.includes(symbol)) continue;
    out.push(symbol);
    if (out.length >= SCANNER_MAX_SYMBOLS_PER_SWEEP) break;
  }
  return out;
}

/** Đọc danh sách quét đã lưu (localStorage JSON); lỗi/thiếu → mặc định. */
export function loadScanList(): string[] {
  try {
    if (typeof localStorage === "undefined") return [...DEFAULT_SCAN_LIST];
    const raw = localStorage.getItem(SCAN_LIST_STORAGE_KEY);
    if (raw === null) return [...DEFAULT_SCAN_LIST];
    const parsed: unknown = JSON.parse(raw);
    const list = parseScanList(parsed);
    return list.length > 0 ? list : [...DEFAULT_SCAN_LIST];
  } catch {
    return [...DEFAULT_SCAN_LIST];
  }
}

/** Lưu danh sách quét (localStorage JSON); lỗi thì bỏ qua (app vẫn chạy). */
export function saveScanList(list: readonly string[]): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(SCAN_LIST_STORAGE_KEY, JSON.stringify(parseScanList(list)));
  } catch {
    // Không throw — danh sách chỉ lưu trong bộ nhớ phiên này.
  }
}

function volumeKindOf(candles: readonly Candle[]): DecisionVolumeKind {
  const kind = candles[0]?.volumeKind;
  if (kind === "exchange" || kind === "tick" || kind === "none") return kind;
  return "none";
}

/** Nhãn khung HTF cho mtfRequiredTimeframes (15 → [60, 240]). */
function htfLabel(tfMinutes: number): "H1" | "H4" | "D1" | null {
  if (tfMinutes === 60) return "H1";
  if (tfMinutes === 240) return "H4";
  if (tfMinutes === 1440) return "D1";
  return null;
}

/**
 * Thu thập nến cho các mã cần quét (chạy trên luồng chính — đọc Hub).
 * Chỉ nến ĐÃ ĐÓNG được đưa vào quét (nến đang chạy không tính).
 */
export function collectScanInput(
  source: ScannerDataSource,
  symbols: readonly string[],
  entryTfMinutes: number = SCANNER_ENTRY_TF_MINUTES,
): Record<string, ScanSymbolCandles> {
  const out: Record<string, ScanSymbolCandles> = {};
  const htfMinutes = mtfRequiredTimeframes(entryTfMinutes);
  for (const symbol of symbols) {
    const isDemo = source.isDemoSymbol(symbol);
    const entry = source
      .candles(symbol, entryTfMinutes)
      .filter((c) => c.closed === true)
      .sort((a, b) => a.ts - b.ts);
    const htf: Record<number, readonly Candle[]> = {};
    for (const tfMin of htfMinutes) {
      const label = htfLabel(tfMin);
      if (label === null) continue;
      htf[tfMin] = source
        .htfCandles(symbol, label)
        .filter((c) => c.closed === true)
        .sort((a, b) => a.ts - b.ts);
    }
    out[symbol] = {
      entry,
      htf,
      volumeKind: volumeKindOf(entry),
      spread: source.spread(symbol),
      isDemo,
    };
  }
  return out;
}

/**
 * Quét 1 mã trên nến đã thu thập (thuần — chạy được trong Node lẫn Worker).
 * Trả về quyết định HIỆN TẠI tại nến đóng gần nhất (không phát PRE/CONFIRM).
 */
export function scanSymbol(
  symbol: string,
  input: ScanSymbolCandles,
  deps: ScanDeps,
  entryTfMinutes: number,
  nowMs: number,
): ScannerRow {
  if (input.isDemo) {
    return {
      symbol,
      decision: "INSUFFICIENT_DATA",
      buyScore: null,
      sellScore: null,
      regime: null,
      topReasons: [],
      hasData: false,
      scannedAt: nowMs,
      note: "demo — không quét",
    };
  }
  const entry = input.entry;
  if (entry.length === 0) {
    return {
      symbol,
      decision: "INSUFFICIENT_DATA",
      buyScore: null,
      sellScore: null,
      regime: null,
      topReasons: [],
      hasData: false,
      scannedAt: nowMs,
      note: "chưa có dữ liệu",
    };
  }
  const tfMs = entryTfMinutes * 60_000;
  const lastBar = entry[entry.length - 1] as Candle;
  const closeTs = lastBar.ts + tfMs;
  const builder = new DecisionIndicatorBuilder({
    symbol,
    entryTfMinutes,
    weights: decisionWeightsOf(deps.config),
    volumeKind: input.volumeKind,
    spread: input.spread,
  });
  builder.prepare(entry, input.htf);
  const snap = builder.snapshotAt(entry.length - 1);
  const scores = deps.scoreFn(snap.scoreInput);
  const out = deps.createEvaluator()({
    symbol,
    timeframeMinutes: entryTfMinutes,
    candleCloseTs: closeTs,
    price: lastBar.c,
    closeGapFilled: lastBar.gapFilled === true,
    scores,
    entryRegime: snap.entryRegime,
    setupRegime: snap.setupRegime,
    trendRegime: snap.trendRegime,
    regimeConfidence: snap.regimeConfidence,
    zonesBuy: snap.zonesBuy,
    zonesSell: snap.zonesSell,
    pivot: snap.pivot,
    swingHigh: snap.swingHigh,
    swingLow: snap.swingLow,
    atr14: snap.atr14,
    spread: input.spread,
    spec: null,
    equity: deps.equity,
    riskPct: deps.riskPct,
    config: deps.config,
  });
  return {
    symbol,
    decision: out.decision,
    buyScore: out.buyScore,
    sellScore: out.sellScore,
    regime: out.regime,
    topReasons: out.reasons.slice(0, 3),
    hasData: true,
    scannedAt: nowMs,
    note:
      out.decision === "INSUFFICIENT_DATA" ? (out.reasons[0] ?? "chưa đủ dữ liệu (warm-up)") : null,
  };
}

export interface RunSweepSyncArgs {
  symbols: readonly string[];
  collected: Record<string, ScanSymbolCandles>;
  /** Số mã tối đa lượt này (theo gói — Pro 8 / VIP 10; 0 = khóa). */
  maxSymbols: number;
  deps: ScanDeps;
  entryTfMinutes?: number;
  nowMs: number;
}

/**
 * Chạy 1 lượt quét đồng bộ trên nến đã thu thập (thuần — Node + Worker
 * dùng chung). Cắt cứng theo maxSymbols (mã vượt giới hạn ghi vào
 * skippedSymbols, không quét lặng lẽ). Đo tookMs thật (TC-35).
 */
export function runSweepSync(args: RunSweepSyncArgs): ScannerSweepResult {
  const startedAt = Date.now();
  const entryTfMinutes = args.entryTfMinutes ?? SCANNER_ENTRY_TF_MINUTES;
  const rows: ScannerRow[] = [];
  const skippedSymbols: ScannerSkippedSymbol[] = [];
  const allowed = args.maxSymbols <= 0 ? [] : args.symbols.slice(0, args.maxSymbols);
  for (const symbol of args.symbols.slice(args.maxSymbols > 0 ? args.maxSymbols : 0)) {
    skippedSymbols.push({
      symbol,
      reason:
        args.maxSymbols <= 0
          ? "Free — scanner là tính năng Pro Full"
          : `vượt giới hạn ${args.maxSymbols} mã/lượt của gói`,
    });
  }
  for (const symbol of allowed) {
    const input = args.collected[symbol];
    if (input === undefined) {
      rows.push({
        symbol,
        decision: "INSUFFICIENT_DATA",
        buyScore: null,
        sellScore: null,
        regime: null,
        topReasons: [],
        hasData: false,
        scannedAt: args.nowMs,
        note: "chưa có dữ liệu",
      });
      continue;
    }
    rows.push(scanSymbol(symbol, input, args.deps, entryTfMinutes, args.nowMs));
  }
  return {
    rows,
    skippedSymbols,
    symbolsRequested: args.symbols.length,
    symbolsScanned: rows.length,
    tookMs: Date.now() - startedAt,
    scannedAt: args.nowMs,
    viaWorker: false,
    entryTimeframeMinutes: entryTfMinutes,
    configVersion: args.deps.config.version,
    error: null,
  };
}

/** Message main thread → worker. */
export interface ScannerWorkerRequest {
  type: "scan";
  symbols: string[];
  entryTfMinutes: number;
  maxSymbols: number;
  collected: Record<string, ScanSymbolCandles>;
  nowMs: number;
}

/** Message worker → main thread. */
export type ScannerWorkerResponse =
  { type: "result"; result: ScannerSweepResult } | { type: "error"; message: string };

/**
 * Xử lý message quét trong Worker (thuần — test được trực tiếp trong
 * Node, không cần Worker thật). Worker file chỉ nối onmessage vào đây.
 */
export function handleScannerWorkerMessage(msg: ScannerWorkerRequest): ScannerSweepResult {
  if (msg === null || typeof msg !== "object" || msg.type !== "scan") {
    throw new Error("[scanner] Message worker không hợp lệ (cần {type:'scan'})");
  }
  const result = runSweepSync({
    symbols: msg.symbols,
    collected: msg.collected,
    maxSymbols: msg.maxSymbols,
    deps: createRealScanDeps(),
    entryTfMinutes: msg.entryTfMinutes,
    nowMs: msg.nowMs,
  });
  result.viaWorker = true;
  return result;
}

/**
 * DataSource mặc định từ MarketDataHub (app): chỉ đọc bộ nhớ Hub.
 * spread lấy từ dataQuality (null khi không có — D-21); demo đọc từ
 * nguồn của mã (store sourceStates — panel truyền vào).
 */
export function hubScannerDataSource(
  hub: MarketDataHub,
  isDemoSymbol: (symbol: string) => boolean,
): ScannerDataSource {
  return {
    candles: (symbol, timeframeMinutes) => hub.candles(symbol, timeframeMinutes),
    htfCandles: (symbol, tf) => hub.htfCandles(symbol, tf),
    isDemoSymbol,
    spread: (symbol) => {
      try {
        return hub.dataQuality(symbol, undefined, Date.now())?.spread ?? null;
      } catch {
        return null;
      }
    },
  };
}

export interface ScannerServiceOptions {
  dataSource: ScannerDataSource;
  /** Factory tạo Worker (mặc định: Worker thật; test truyền fake/không truyền để chạy sync). */
  createWorker?: () => Worker;
  nowMs?: () => number;
}

/**
 * ScannerService — sở hữu Worker + đọc Hub trên luồng chính.
 * `scanNow` thử Worker trước; Worker chết/lỗi → tạo lại 1 lần + thử
 * lại; vẫn lỗi → trả kết quả kèm `error` (không crash app). Không tạo
 * được Worker → chạy đồng bộ (`viaWorker: false`).
 */
export class ScannerService {
  private readonly dataSource: ScannerDataSource;
  private readonly createWorker: (() => Worker) | null;
  private readonly nowMs: () => number;
  private worker: Worker | null = null;
  private workerRecreated = false;
  private disposed = false;

  constructor(opts: ScannerServiceOptions) {
    this.dataSource = opts.dataSource;
    this.createWorker = opts.createWorker ?? null;
    this.nowMs = opts.nowMs ?? (() => Date.now());
  }

  /** Quét đồng bộ trên luồng chính (dùng cho test + fallback khi không có Worker). */
  scanNowSync(symbols: readonly string[], maxSymbols: number): ScannerSweepResult {
    const collected = collectScanInput(this.dataSource, symbols);
    return runSweepSync({
      symbols,
      collected,
      maxSymbols,
      deps: createRealScanDeps(),
      nowMs: this.nowMs(),
    });
  }

  /** Quét qua Worker (mặc định); lỗi Worker → thử lại 1 lần → vẫn lỗi thì trả error. */
  async scanNow(symbols: readonly string[], maxSymbols: number): Promise<ScannerSweepResult> {
    const collected = collectScanInput(this.dataSource, symbols);
    const nowMs = this.nowMs();
    const worker = this.ensureWorker();
    if (worker === null) {
      return runSweepSync({
        symbols,
        collected,
        maxSymbols,
        deps: createRealScanDeps(),
        nowMs,
      });
    }
    try {
      const result = await this.postToWorker(worker, {
        type: "scan",
        symbols: [...symbols],
        entryTfMinutes: SCANNER_ENTRY_TF_MINUTES,
        maxSymbols,
        collected,
        nowMs,
      });
      return result;
    } catch (err) {
      // Worker chết/lỗi: tạo lại 1 lần + thử lại (§9.4).
      this.killWorker();
      if (!this.workerRecreated) {
        this.workerRecreated = true;
        const retry = this.ensureWorker();
        if (retry !== null) {
          try {
            return await this.postToWorker(retry, {
              type: "scan",
              symbols: [...symbols],
              entryTfMinutes: SCANNER_ENTRY_TF_MINUTES,
              maxSymbols,
              collected,
              nowMs,
            });
          } catch {
            // Rơi xuống dưới: trả kết quả lỗi.
          }
        }
      }
      const message = err instanceof Error ? err.message : String(err);
      return {
        rows: [],
        skippedSymbols: [],
        symbolsRequested: symbols.length,
        symbolsScanned: 0,
        tookMs: 0,
        scannedAt: nowMs,
        viaWorker: true,
        entryTimeframeMinutes: SCANNER_ENTRY_TF_MINUTES,
        configVersion: createScannerConfig().version,
        error: message,
      };
    }
  }

  dispose(): void {
    this.disposed = true;
    this.killWorker();
  }

  private ensureWorker(): Worker | null {
    if (this.disposed) return null;
    if (this.worker !== null) return this.worker;
    try {
      const factory =
        this.createWorker ??
        (() =>
          new Worker(new URL("../workers/scanner.worker.ts", import.meta.url), {
            type: "module",
          }));
      this.worker = factory();
      return this.worker;
    } catch {
      return null;
    }
  }

  private killWorker(): void {
    if (this.worker !== null) {
      try {
        this.worker.terminate();
      } catch {
        // Bỏ qua lỗi terminate.
      }
      this.worker = null;
    }
  }

  private postToWorker(worker: Worker, request: ScannerWorkerRequest): Promise<ScannerSweepResult> {
    return new Promise<ScannerSweepResult>((resolve, reject) => {
      const onMessage = (event: MessageEvent<ScannerWorkerResponse>) => {
        cleanup();
        const data = event.data;
        if (data.type === "result") resolve(data.result);
        else reject(new Error(data.message));
      };
      const onError = (event: ErrorEvent) => {
        cleanup();
        reject(new Error(event.message || "[scanner] Worker lỗi không rõ nguyên nhân"));
      };
      const cleanup = () => {
        worker.removeEventListener("message", onMessage as EventListener);
        worker.removeEventListener("error", onError as EventListener);
      };
      worker.addEventListener("message", onMessage as EventListener);
      worker.addEventListener("error", onError as EventListener);
      worker.postMessage(request);
    });
  }
}
