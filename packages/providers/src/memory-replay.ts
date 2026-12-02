import type {
  Candle,
  HistoryTimeframe,
  IMarketDataProvider,
  ObservableLike,
  ProviderStatus,
  Tick,
  VolumeKind,
} from "@goldpulse/core";
import { CandleAggregator } from "@goldpulse/core";
import { createStatusSubject } from "./base.js";

/**
 * MemoryReplayProvider (dac ta GD3 muc 5) — giong ReplayProvider nhung
 * nhan truc tiep mang nen trong bo nho thay vi doc file CSV: KHONG
 * import node:fs, chay duoc trong browser (demo tren web artifact).
 *
 * Scheduler noi tiep dung 1 timer duy nhat: phat tung tick theo thu tu,
 * moi tick cach nhau speedMsPerBar (0 = phat ngay lap tuc lien tiep).
 * Mac dinh moi nen chi phat 1 tick mang gia dong. Bat `ohlcTicks` de
 * phat 4 tick/nen theo thu tu open, high, low, close (volume chi o
 * tick close) — bat buoc neu muon Hub dung lai dung OHLC tu replay.
 *
 * KhaC ReplayProvider (file): 4 tick ohlcTicks o day DUOC TRAI THOI GIAN
 * trong phut (+0s/+15s/+30s/+45s) thay vi cung 1 ts. Ly do (tich hop GD4):
 * AlertEngine yeu cau on dinh >= 3 tick VA >= 3 giay trong cung 1 nen;
 * 4 tick cung ts thi elapsed luon 0s nen canh bao khong bao gio PRE du
 * co 4 tick. Hub gom tick theo phut (floor ts / 60s) nen OHLC van dung.
 * ReplayProvider giu nguyen cung-ts vi test cua no pin hanh vi do.
 */
export interface MemoryReplayProviderOptions {
  ohlcTicks?: boolean;
}

export class MemoryReplayProvider implements IMarketDataProvider {
  readonly id = "memory-replay";
  /**
   * V11-1 (A3): fixture replay la du lieu tong hop — khong khai loai
   * volume; nen nao trong fixture tu mang volumeKind thi Hub giu
   * nguyen, con lai mac dinh "unknown".
   */
  readonly volumeKind: VolumeKind = "unknown";
  private readonly subject = createStatusSubject();
  private readonly candles: Candle[];
  private readonly ohlcTicks: boolean;
  private ticks: Tick[] = [];
  private connected = false;
  /** Toc do hien tai (ms/nen); setSpeed() doi gia tri nay cho cac tick tiep theo. */
  private speedMs: number;
  /** Timer duy nhat cua scheduler; null khi khong co tick nao dang cho. */
  private timer: ReturnType<typeof setTimeout> | null = null;
  private onTick: ((t: Tick) => void) | null = null;
  private nextIndex = 0;
  private emittedCount = 0;
  private lastEmittedTs: number | undefined = undefined;
  private active = false;
  private paused = false;

  constructor(
    candles: Candle[],
    private readonly symbol: string,
    speedMsPerBar = 0,
    opts?: MemoryReplayProviderOptions,
  ) {
    this.candles = candles.map((c) => ({ ...c }));
    this.speedMs = Math.max(0, speedMsPerBar);
    this.ohlcTicks = opts?.ohlcTicks ?? false;
  }

  get status$(): ObservableLike<ProviderStatus> {
    return this.subject.status$;
  }

  async symbols(): Promise<string[]> {
    return [this.symbol];
  }

  async connect(): Promise<void> {
    this.connected = true;
    this.subject.emit("connected");
  }

  subscribe(symbols: string[], onTick: (t: Tick) => void): () => void {
    if (!this.connected)
      throw new Error("[memory-replay] Chua connect() — goi connect() truoc khi subscribe");
    if (!symbols.includes(this.symbol)) return () => undefined;
    this.clearTimer();
    this.onTick = onTick;
    this.nextIndex = 0;
    this.emittedCount = 0;
    this.lastEmittedTs = undefined;
    this.active = true;
    this.paused = false;
    this.ticks = this.buildTicks();
    this.pump();
    return () => {
      this.stop();
    };
  }

  /** Danh sach tick se phat: 1 tick/nen (gia dong) hoac 4 tick/nen (o/h/l/c). */
  private buildTicks(): Tick[] {
    if (!this.ohlcTicks) {
      return this.candles.map((c) => ({
        symbol: this.symbol,
        ts: c.ts,
        last: c.c,
        bid: c.c,
        volume: c.v,
      }));
    }
    // 4 tick trai deu trong phut (+0/+15/+30/+45s): gio gia lap tien
    // trong nen nen AlertEngine do duoc do on dinh theo thoi gian that
    // (xem ghi chu o dau file). Hub gom theo phut nen OHLC khong doi.
    return this.candles.flatMap((c) => [
      { symbol: this.symbol, ts: c.ts, last: c.o, bid: c.o, volume: 0 },
      { symbol: this.symbol, ts: c.ts + 15_000, last: c.h, bid: c.h, volume: 0 },
      { symbol: this.symbol, ts: c.ts + 30_000, last: c.l, bid: c.l, volume: 0 },
      { symbol: this.symbol, ts: c.ts + 45_000, last: c.c, bid: c.c, volume: c.v },
    ]);
  }

  async history(symbol: string, tf: HistoryTimeframe, from: number, to: number): Promise<Candle[]> {
    if (symbol !== this.symbol) return [];
    const m1 = this.candles.filter((c) => c.ts >= from && c.ts <= to).map((c) => ({ ...c }));
    // V11-1b §2.2: khung HTF gop tu fixture M1 (can cho test TC-30 —
    // fixture M1 co san, khong can fixture HTF rieng).
    if (tf === "1m") return m1;
    const minutes = tf === "1h" ? 60 : tf === "4h" ? 240 : 1440;
    return CandleAggregator.aggregate(m1, minutes);
  }

  async serverTime(): Promise<number> {
    // Replay: gio server = moc mo cua nen cuoi cung (dong ho gia).
    const last = this.candles[this.candles.length - 1];
    return last ? last.ts : Date.now();
  }

  /** Dung phat (clear timer), khong doi status. */
  pause(): void {
    this.paused = true;
    this.clearTimer();
  }

  /** Tiep tuc phat tu tick ke tiep (khong phat lai tu dau, khong phat trung). */
  resume(): void {
    if (!this.active || !this.paused) return;
    this.paused = false;
    this.pump();
  }

  /** Gia lap mat ket noi: dung phat + status "down". */
  simulateDisconnect(): void {
    this.pause();
    this.subject.emit("down");
  }

  /** Gia lap ket noi lai: "reconnecting" roi "connected", sau do tiep tuc phat. */
  simulateReconnect(): void {
    this.subject.emit("reconnecting");
    this.subject.emit("connected");
    this.resume();
  }

  /**
   * Dong ho gia cua replay: ts cua tick vua phat gan nhat; chua phat tick nao
   * thi tra ts nen dau tien; chua co nen thi tra 0.
   */
  getSimulatedTime(): number {
    if (this.lastEmittedTs !== undefined) return this.lastEmittedTs;
    const first = this.candles[0];
    return first ? first.ts : 0;
  }

  /** Doi toc do cho cac tick tiep theo (am thi coi nhu 0). */
  setSpeed(msPerBar: number): void {
    this.speedMs = Math.max(0, msPerBar);
    if (this.timer !== null) {
      this.clearTimer();
      this.scheduleNext();
    }
  }

  /** So tick da phat tu lan subscribe gan nhat. */
  getEmittedCount(): number {
    return this.emittedCount;
  }

  /** Tong so tick se phat trong lan subscribe hien tai. */
  getTotalTicks(): number {
    return this.ticks.length;
  }

  /** Phat 1 tick tai nextIndex; tra ve true neu con tick tiep theo. */
  private emitTick(): boolean {
    const cb = this.onTick;
    const t = this.ticks[this.nextIndex];
    if (cb === null || t === undefined) return false;
    this.nextIndex += 1;
    this.emittedCount += 1;
    this.lastEmittedTs = t.ts;
    cb(t);
    return this.nextIndex < this.ticks.length;
  }

  /** Phat tick hien tai (ngay lap tuc), roi hen tick ke tiep neu toc do > 0. */
  private pump(): void {
    if (!this.active || this.paused) return;
    if (this.speedMs === 0) {
      while (this.active && !this.paused && this.nextIndex < this.ticks.length) {
        this.emitTick();
      }
      if (this.nextIndex >= this.ticks.length) this.active = false;
      return;
    }
    const more = this.emitTick();
    if (!more) {
      this.active = false;
      return;
    }
    if (!this.active || this.paused) return;
    this.scheduleNext();
  }

  /** Hen tick ke tiep sau speedMs; toc do 0 thi phat ngay qua pump(). */
  private scheduleNext(): void {
    if (!this.active || this.paused) return;
    if (this.nextIndex >= this.ticks.length) {
      this.active = false;
      return;
    }
    if (this.speedMs === 0) {
      this.pump();
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.pump();
    }, this.speedMs);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** Dung scheduler (unsubscribe): clear timer, huy dang ky tick. */
  private stop(): void {
    this.clearTimer();
    this.active = false;
    this.onTick = null;
    this.paused = false;
  }
}
