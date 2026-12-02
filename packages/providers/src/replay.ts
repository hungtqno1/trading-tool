import { readFileSync } from "node:fs";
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
 * ReplayProvider — phat lai CSV fixture theo toc do tuy chinh (doc muc 10).
 * BAT BUOC dung cho moi test canh bao (thay cho du lieu that).
 * Doc CSV co cot: ts,open,high,low,close,volume (ts = epoch ms).
 *
 * Scheduler noi tiep dung 1 timer duy nhat: phat tung tick theo thu tu CSV,
 * moi tick cach nhau speedMsPerBar (0 = phat ngay lap tuc lien tiep).
 * Ho tro pause/resume, gia lap mat/ket noi lai, dong ho gia (getSimulatedTime)
 * va doi toc do giua chung — phuc vu TC-10/TC-11 (doc muc 12).
 * Mac dinh moi nen chi phat 1 tick mang gia dong. Bat `ohlcTicks` de phat
 * 4 tick/nen theo thu tu open, high, low, close (volume chi o tick close)
 * — bat buoc neu muon Hub dung lai dung OHLC tu replay (vd. TC-01
 * end-to-end), vi 1 tick/nen khong the khoi phuc gia mo/cao/thap.
 */
export interface ReplayProviderOptions {
  ohlcTicks?: boolean;
}

export class ReplayProvider implements IMarketDataProvider {
  readonly id = "replay";
  /** V11-1 (A3): nhu MemoryReplayProvider — fixture khong khai loai volume. */
  readonly volumeKind: VolumeKind = "unknown";
  private readonly subject = createStatusSubject();
  private candles: Candle[] = [];
  private ticks: Tick[] = [];
  private readonly ohlcTicks: boolean;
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
    private readonly csvPath: string,
    private readonly symbol: string,
    speedMsPerBar = 0,
    opts?: ReplayProviderOptions,
  ) {
    this.speedMs = Math.max(0, speedMsPerBar);
    this.ohlcTicks = opts?.ohlcTicks ?? false;
  }

  get status$(): ObservableLike<ProviderStatus> {
    return this.subject.status$;
  }

  /** Nap CSV vao bo nho (goi 1 lan truoc khi dung history/subscribe). */
  load(): Candle[] {
    const raw = readFileSync(this.csvPath, "utf-8");
    const lines = raw.split(/\r?\n/).filter((l) => l.trim() !== "" && !l.startsWith("ts,"));
    this.candles = lines.map((line) => {
      const parts = line.split(",").map(Number);
      if (parts.length !== 6) {
        throw new Error(`[replay] Dong CSV khong hop le: ${line}`);
      }
      const [ts, o, h, l, c, v] = parts as [number, number, number, number, number, number];
      if ([ts, o, h, l, c, v].some((n) => !Number.isFinite(n))) {
        throw new Error(`[replay] Dong CSV khong hop le: ${line}`);
      }
      return { ts, o, h, l, c, v, closed: true };
    });
    return this.candles;
  }

  async symbols(): Promise<string[]> {
    return [this.symbol];
  }

  async connect(): Promise<void> {
    if (this.candles.length === 0) this.load();
    this.connected = true;
    this.subject.emit("connected");
  }

  subscribe(symbols: string[], onTick: (t: Tick) => void): () => void {
    if (!this.connected)
      throw new Error("[replay] Chua connect() — goi connect() truoc khi subscribe");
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
    return this.candles.flatMap((c) => [
      { symbol: this.symbol, ts: c.ts, last: c.o, bid: c.o, volume: 0 },
      { symbol: this.symbol, ts: c.ts, last: c.h, bid: c.h, volume: 0 },
      { symbol: this.symbol, ts: c.ts, last: c.l, bid: c.l, volume: 0 },
      { symbol: this.symbol, ts: c.ts, last: c.c, bid: c.c, volume: c.v },
    ]);
  }

  async history(symbol: string, tf: HistoryTimeframe, from: number, to: number): Promise<Candle[]> {
    if (symbol !== this.symbol) return [];
    if (this.candles.length === 0) this.load();
    const m1 = this.candles.filter((c) => c.ts >= from && c.ts <= to);
    // V11-1b §2.2: khung HTF gop tu fixture M1 (can cho test TC-30 —
    // fixture M1 co san, khong can fixture HTF rieng).
    if (tf === "1m") return m1;
    const minutes = tf === "1h" ? 60 : tf === "4h" ? 240 : 1440;
    return CandleAggregator.aggregate(m1, minutes);
  }

  async serverTime(): Promise<number> {
    // Replay: gio server = moc mo cua nen cuoi cung (dong ho gia).
    if (this.candles.length === 0) this.load();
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
