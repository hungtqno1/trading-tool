import { readFileSync } from "node:fs";
import type {
  Candle,
  IMarketDataProvider,
  ObservableLike,
  ProviderStatus,
  Tick,
} from "@goldpulse/core";
import { createStatusSubject } from "./base.js";

/**
 * ReplayProvider — phat lai CSV fixture theo toc do tuy chinh (doc muc 10).
 * BAT BUOC dung cho moi test canh bao (thay cho du lieu that).
 * Doc CSV co cot: ts,open,high,low,close,volume (ts = epoch ms).
 */
export class ReplayProvider implements IMarketDataProvider {
  readonly id = "replay";
  private readonly subject = createStatusSubject();
  private candles: Candle[] = [];
  private timers: ReturnType<typeof setTimeout>[] = [];
  private connected = false;

  constructor(
    private readonly csvPath: string,
    private readonly symbol: string,
    private readonly speedMsPerBar = 0,
  ) {}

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
    const step = Math.max(0, this.speedMsPerBar);
    this.candles.forEach((c, i) => {
      this.timers.push(
        setTimeout(() => {
          onTick({ symbol: this.symbol, ts: c.ts, last: c.c, bid: c.c, volume: c.v });
        }, step * i),
      );
    });
    return () => {
      for (const t of this.timers) clearTimeout(t);
      this.timers = [];
    };
  }

  async history(symbol: string, _tf: "1m", from: number, to: number): Promise<Candle[]> {
    if (symbol !== this.symbol) return [];
    if (this.candles.length === 0) this.load();
    return this.candles.filter((c) => c.ts >= from && c.ts <= to);
  }

  async serverTime(): Promise<number> {
    // Replay: gio server = moc mo cua nen cuoi cung (dong ho gia).
    if (this.candles.length === 0) this.load();
    const last = this.candles[this.candles.length - 1];
    return last ? last.ts : Date.now();
  }
}
