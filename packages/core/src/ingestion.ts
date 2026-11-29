import { MINUTE_MS, M1_RETENTION_DAYS, retentionCutoff } from "./candle-store.js";
import type { CandleStore } from "./candle-store.js";
import { filterWeekendFillerCandles } from "./weekend-filler.js";
import type { Candle, IMarketDataProvider } from "./types.js";

/**
 * Lay du lieu chu dong (proactive ingestion) — mo rong da nguon (doc muc 10).
 *
 * - Chay nen theo lich: dinh ky goi history() cua provider NGUON CHINH
 *   de tai nen M1 moi va va lo hong, luu qua CandleStore.
 * - Khong viet lai logic va gap cua Hub: Hub (market-data-hub.ts) van
 *   la duong realtime — tu danh dau placeholder missing va goi history()
 *   khi noi lai (patchGaps, event "candle:patched"). Ingestion dung
 *   cung nguon history() do, nhung o muc do chu dong: moi chu ky tai
 *   lai cua so tu moc watermark den phut dong gan nhat, nen cac phut
 *   truoc day thieu se duoc tai lai; patchGaps() tai lai dung cac
 *   khoang do CandleStore.findGaps() chi ra.
 * - Chi luu nen M1 goc (da dong). Nen khung gop tinh lai tu M1 khi doc.
 * - Dong ho / timer inject duoc de test bang dong ho gia (khong dung
 *   setInterval that trong logic loi, khong goi mang that trong test).
 */

export interface IngestionTimer {
  setInterval(handler: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

/** Timer that, dung cho chay that (browser / Node). */
export class RealTimer implements IngestionTimer {
  setInterval(handler: () => void, ms: number): unknown {
    return setInterval(handler, ms);
  }

  clearInterval(handle: unknown): void {
    clearInterval(handle as ReturnType<typeof setInterval>);
  }
}

export interface IngestionSymbolConfig {
  symbol: string;
  /** Chu ky rieng cho symbol (ms); mac dinh lay intervalMs chung. */
  intervalMs?: number;
}

export interface IngestionConfig {
  symbols: (string | IngestionSymbolConfig)[];
  /** Chu ky mac dinh giua cac lan tai (ms). */
  intervalMs: number;
  /** Lan tai dau tien se lay lich su trong N phut truoc (mac dinh 120). */
  lookbackMinutes?: number;
  /** So ngay M1 giu lai; prune moi chu ky (mac dinh 180, doc muc 10). */
  retentionDays?: number;
}

export interface IngestionDeps {
  /** Tra ve provider NGUON CHINH cua symbol (vd. lay tu MultiSourceAggregator). */
  getProvider: (symbol: string) => IMarketDataProvider | undefined;
  store: CandleStore;
  timer?: IngestionTimer;
  now?: () => number;
  /** Goi khi 1 symbol tai loi (khong throw ra ngoai chu ky). */
  onError?: (symbol: string, err: unknown) => void;
}

export interface IngestionStatus {
  running: boolean;
  symbols: string[];
  lastRunAt: number | null;
  lastPruned: number;
  /** Loi gan nhat theo symbol (message), neu co. */
  lastError: Record<string, string>;
}

interface SymbolRuntime {
  symbol: string;
  intervalMs: number;
  /** Moc ts (mo nen M1) cua lan tai thanh cong gan nhat; null neu chua tai. */
  watermark: number | null;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export class IngestionService {
  private readonly symbols: SymbolRuntime[] = [];
  private readonly lookbackMinutes: number;
  private readonly retentionDays: number;
  private readonly timerHandles = new Map<number, unknown>();
  private activeTimer: IngestionTimer | null = null;
  private lastRunAt: number | null = null;
  private lastPruned = 0;
  private readonly lastError = new Map<string, string>();
  private running = false;

  constructor(
    config: IngestionConfig,
    private readonly deps: IngestionDeps,
  ) {
    if (config.intervalMs <= 0) {
      throw new Error(`intervalMs phai > 0, nhan duoc: ${config.intervalMs}`);
    }
    this.lookbackMinutes = config.lookbackMinutes ?? 120;
    if (this.lookbackMinutes <= 0) {
      throw new Error(`lookbackMinutes phai > 0, nhan duoc: ${config.lookbackMinutes}`);
    }
    this.retentionDays = config.retentionDays ?? M1_RETENTION_DAYS;
    if (this.retentionDays <= 0) {
      throw new Error(`retentionDays phai > 0, nhan duoc: ${config.retentionDays}`);
    }
    const seen = new Set<string>();
    for (const entry of config.symbols) {
      const symbol = typeof entry === "string" ? entry : entry.symbol;
      const intervalMs =
        typeof entry === "string" ? config.intervalMs : (entry.intervalMs ?? config.intervalMs);
      if (intervalMs <= 0) {
        throw new Error(`Symbol ${symbol}: intervalMs phai > 0`);
      }
      if (seen.has(symbol)) {
        throw new Error(`Trung symbol trong cau hinh ingestion: ${symbol}`);
      }
      seen.add(symbol);
      this.symbols.push({ symbol, intervalMs, watermark: null });
    }
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Bat dau lich chay nen. Goi 2 lan khong tao them timer. */
  start(): void {
    if (this.running) return;
    this.running = true;
    const timer = this.deps.timer ?? new RealTimer();
    const byInterval = new Map<number, SymbolRuntime[]>();
    for (const runtime of this.symbols) {
      const group = byInterval.get(runtime.intervalMs);
      if (group) group.push(runtime);
      else byInterval.set(runtime.intervalMs, [runtime]);
    }
    for (const [intervalMs] of byInterval) {
      const handle = timer.setInterval(() => {
        void this.runCycle();
      }, intervalMs);
      this.timerHandles.set(intervalMs, handle);
    }
    // Giu lai timer de stop() dung duoc khi deps.timer la RealTimer mac dinh.
    this.activeTimer = timer;
  }

  /** Dung lich chay nen; timer da hen se khong chay nua. */
  stop(): void {
    const timer = this.activeTimer ?? this.deps.timer;
    if (timer) {
      for (const handle of this.timerHandles.values()) timer.clearInterval(handle);
    }
    this.timerHandles.clear();
    this.activeTimer = null;
    this.running = false;
  }

  /** Chay 1 chu ky tai cho moi symbol ngay lap tuc (dung cho test / kich tay). */
  async runCycle(nowMs?: number): Promise<void> {
    const now = nowMs ?? this.deps.now?.() ?? Date.now();
    this.lastRunAt = now;
    this.lastPruned = this.deps.store.prune(retentionCutoff(now, this.retentionDays));
    for (const runtime of this.symbols) {
      await this.fetchSymbol(runtime, now);
    }
  }

  /**
   * Va lo hong chu dong: tim cac khoang thieu trong [from, to] qua
   * CandleStore.findGaps() roi tai lai dung cac khoang do. Tra ve so nen da luu.
   */
  async patchGaps(symbol: string, from: number, to: number): Promise<number> {
    const provider = this.deps.getProvider(symbol);
    if (!provider) {
      throw new Error(`Khong co provider nguon chinh cho ${symbol}`);
    }
    const gaps = this.deps.store.findGaps(symbol, from, to);
    let saved = 0;
    for (const gap of gaps) {
      const candles = await provider.history(symbol, "1m", gap.from, gap.to);
      saved += this.storeCandles(symbol, candles);
    }
    return saved;
  }

  /** Tai lai 1 khoang tuy y (vd. backfill thu cong). Tra ve so nen da luu. */
  async backfill(symbol: string, from: number, to: number): Promise<number> {
    const provider = this.deps.getProvider(symbol);
    if (!provider) {
      throw new Error(`Khong co provider nguon chinh cho ${symbol}`);
    }
    const candles = await provider.history(symbol, "1m", from, to);
    return this.storeCandles(symbol, candles);
  }

  status(): IngestionStatus {
    const lastError: Record<string, string> = {};
    for (const [symbol, message] of this.lastError) lastError[symbol] = message;
    return {
      running: this.running,
      symbols: this.symbols.map((s) => s.symbol),
      lastRunAt: this.lastRunAt,
      lastPruned: this.lastPruned,
      lastError,
    };
  }

  // ---- Noi bo ----

  /** Nen lay tu history() la nen da dong theo dinh nghia; chot co closed = true. */
  private asClosed(candles: readonly Candle[]): Candle[] {
    return candles.map((c) => ({ ...c, closed: true }));
  }

  /**
   * Luu nen history: loc nen filler cuoi tuan cua vang truoc khi luu
   * (GĐ6, ADR-0025 — weekend-filler.ts) de CandleStore / SQLite chi
   * giu nen giao dich that. Tra ve so nen da luu.
   */
  private storeCandles(symbol: string, candles: readonly Candle[]): number {
    const { kept } = filterWeekendFillerCandles(symbol, candles);
    return this.deps.store.save(symbol, this.asClosed(kept));
  }

  private async fetchSymbol(runtime: SymbolRuntime, now: number): Promise<void> {
    const provider = this.deps.getProvider(runtime.symbol);
    if (!provider) {
      this.lastError.set(runtime.symbol, `Khong co provider nguon chinh cho ${runtime.symbol}`);
      return;
    }
    // Chi tai den nen M1 da dong gan nhat: moc mo cua phut hien tai
    // chua dong, khong luu nen dang chay.
    const lastClosedTs = Math.floor(now / MINUTE_MS) * MINUTE_MS - MINUTE_MS;
    let from: number;
    if (runtime.watermark !== null) {
      from = runtime.watermark + MINUTE_MS;
    } else {
      const latest = this.deps.store.latest(runtime.symbol);
      from =
        latest !== null
          ? latest.ts + MINUTE_MS
          : lastClosedTs - (this.lookbackMinutes - 1) * MINUTE_MS;
    }
    if (from > lastClosedTs) return; // Chua co phut moi nao dong.
    try {
      const candles = await provider.history(runtime.symbol, "1m", from, lastClosedTs);
      this.storeCandles(runtime.symbol, candles);
      // Chi tien watermark khi tai thanh cong: loi thi chu ky sau tai lai
      // cung cua so (tu phuc hoi, khong mat du lieu).
      runtime.watermark = lastClosedTs;
      this.lastError.delete(runtime.symbol);
    } catch (err) {
      this.lastError.set(runtime.symbol, errorMessage(err));
      this.deps.onError?.(runtime.symbol, err);
    }
  }
}
