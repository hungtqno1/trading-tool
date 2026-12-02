import type {
  Candle,
  HistoryTimeframe,
  IMarketDataProvider,
  ObservableLike,
  ProviderStatus,
  Tick,
} from "@goldpulse/core";
import { createStatusSubject, fetchJson } from "./base.js";

export interface FrankfurterProviderOptions {
  symbols?: string[];
  restBase?: string;
  fetchImpl?: typeof fetch;
  /** Chu ky polling ty gia ngay (ms). Mac dinh 1 ngay — day la ty gia NGAY. */
  pollIntervalMs?: number;
}

const DEFAULT_SYMBOLS = ["EURUSD", "GBPUSD"];
const DAY_MS = 86_400_000;
const DEFAULT_POLL_INTERVAL_MS = DAY_MS;

/**
 * Frankfurter v2 — nguon tham chieu ty gia NGAY cho FX (ADR-0005).
 * - `GET /v2/rates?base=usd&quotes=eur,gbp`, `GET /v2/rate/{base}/{quote}`,
 *   lich su `GET /v2/rates?from=YYYY-MM-DD&to=YYYY-MM-DD&base=...&quotes=...`.
 * - Khong can key/tai khoan; khong quota thang/ngay; dung thuong mai mien phi.
 * - XAU co trong v2 nhung la reference rate NGAY, KHONG phai gia live
 *   ("isn't built for live trading") — chi lam nguon tham chieu ngay,
 *   KHONG dung lam nguon tick realtime hay gia vang live.
 * - history() tra nen NGAY (1 nen/ngay, o=h=l=c=ty gia ngay do), khong phai
 *   nen M1 — giao dien history() chi co tf "1m" nen ghi ro gioi han nay.
 * - subscribe() = polling ngay theo chu ky cau hinh duoc (mac dinh 1 ngay).
 */
export class FrankfurterProvider implements IMarketDataProvider {
  readonly id = "frankfurter";
  private readonly subject = createStatusSubject();
  private readonly configuredSymbols: string[];
  private readonly restBase: string;
  private readonly fetchImpl: typeof fetch;
  private readonly pollIntervalMs: number;

  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private currentSymbols: string[] = [];
  private currentOnTick: ((t: Tick) => void) | null = null;
  private everConnected = false;

  private lastLatencyMsValue = 0;
  private lastTickAtValue = 0;

  constructor(opts: FrankfurterProviderOptions = {}) {
    this.restBase = opts.restBase ?? "https://api.frankfurter.dev/v2";
    if (!this.restBase.startsWith("https://")) {
      throw new Error("[frankfurter] restBase phai bat dau bang https://");
    }
    this.configuredSymbols = opts.symbols ?? [...DEFAULT_SYMBOLS];
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.pollIntervalMs = opts.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    if (this.pollIntervalMs <= 0) {
      throw new Error("[frankfurter] pollIntervalMs phai > 0");
    }
  }

  get status$(): ObservableLike<ProviderStatus> {
    return this.subject.status$;
  }

  /** Do tre cua tick gan nhat (ms) — Date.now() - ts, toi thieu 0. */
  get lastLatencyMs(): number {
    return this.lastLatencyMsValue;
  }

  /** Timestamp (ms) cua tick gan nhat. */
  get lastTickAt(): number {
    return this.lastTickAtValue;
  }

  async symbols(): Promise<string[]> {
    return [...this.configuredSymbols];
  }

  /** "EURUSD" -> { base: "EUR", quote: "USD" } (3 ky tu dau = base). */
  private splitPair(symbol: string): { base: string; quote: string } {
    const s = symbol.toUpperCase();
    return { base: s.slice(0, 3), quote: s.slice(3) };
  }

  private toISODate(ms: number): string {
    return new Date(ms).toISOString().slice(0, 10);
  }

  private parseDateMs(date: string): number {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
    if (!m) return Number.NaN;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  /**
   * Kiem tra ket noi bang /v2/rates. KHONG emit "connected" o day:
   * trang thai "connected" chi co nghia khi vong polling dau tien tra ve
   * ty gia that.
   */
  async connect(): Promise<void> {
    try {
      await fetchJson(this.fetchImpl, `${this.restBase}/rates?base=USD&quotes=EUR`);
    } catch (err) {
      this.subject.emit("down");
      throw err;
    }
  }

  /** Ty gia ngay moi nhat cua 1 cap: { rate, dateMs (00:00 UTC ngay do) }. */
  private async fetchLatestRate(symbol: string): Promise<{ rate: number; dateMs: number }> {
    const { base, quote } = this.splitPair(symbol);
    const url = `${this.restBase}/rate/${encodeURIComponent(base)}/${encodeURIComponent(quote)}`;
    const data = await fetchJson(this.fetchImpl, url);
    const obj = data as { rate?: unknown; date?: unknown } | null;
    const rate = Number(obj?.rate);
    const dateMs = typeof obj?.date === "string" ? this.parseDateMs(obj.date) : Number.NaN;
    if (!Number.isFinite(rate) || !Number.isFinite(dateMs)) {
      throw new Error("[frankfurter] Phuong thuc /v2/rate tra ve khong hop le");
    }
    return { rate, dateMs };
  }

  async serverTime(): Promise<number> {
    const { dateMs } = await this.fetchLatestRate(this.configuredSymbols[0] ?? "EURUSD");
    return dateMs;
  }

  async history(symbol: string, tf: HistoryTimeframe, from: number, to: number): Promise<Candle[]> {
    // V11-1b §2.2: Frankfurter chi co ty gia NGAY — H1/H4 throw ro
    // (khong bia nen gio tu nen ngay); D1 tra dung nen ngay.
    if (tf !== "1day") {
      throw new Error(
        `[frankfurter] Chi ho tro nen ngay (khung "1day") — khong co du lieu khung "${tf}"`,
      );
    }
    const { base, quote } = this.splitPair(symbol);
    const url =
      `${this.restBase}/rates?from=${this.toISODate(from)}&to=${this.toISODate(to)}` +
      `&base=${encodeURIComponent(base)}&quotes=${encodeURIComponent(quote)}`;
    const data = await fetchJson(this.fetchImpl, url);
    const rates = (data as { rates?: unknown } | null)?.rates;
    if (rates === null || typeof rates !== "object") {
      throw new Error("[frankfurter] Phuong thuc /v2/rates tra ve khong hop le");
    }
    const candles: Candle[] = [];
    for (const [date, row] of Object.entries(rates as Record<string, unknown>)) {
      const rate = Number((row as Record<string, unknown> | null)?.[quote]);
      const ts = this.parseDateMs(date);
      if (!Number.isFinite(rate) || !Number.isFinite(ts)) continue;
      // Nen NGAY: o=h=l=c=ty gia ngay do, v=0 (khong co volume).
      candles.push({ ts, o: rate, h: rate, l: rate, c: rate, v: 0, closed: true });
    }
    candles.sort((a, b) => a.ts - b.ts);
    return candles.filter((c) => c.ts >= from && c.ts <= to);
  }

  subscribe(symbols: string[], onTick: (t: Tick) => void): () => void {
    this.stopPolling();
    this.polling = true;
    this.everConnected = false;
    this.currentSymbols = [...symbols];
    this.currentOnTick = onTick;
    void this.pollOnce();
    this.pollTimer = setInterval(() => {
      void this.pollOnce();
    }, this.pollIntervalMs);
    return () => this.unsubscribe();
  }

  private async pollOnce(): Promise<void> {
    if (!this.polling) return;
    try {
      // Moi symbol goi rieng 1 call /v2/rate/{base}/{quote} qua fetchLatestRate
      // (khong co endpoint gop nhieu cap trong 1 call o tier free).
      const results = await Promise.all(
        this.currentSymbols.map(async (symbol) => ({
          symbol,
          ...(await this.fetchLatestRate(symbol)),
        })),
      );
      if (!this.polling) return;
      if (!this.everConnected) {
        this.everConnected = true;
        this.subject.emit("connected");
      }
      const now = Date.now();
      for (const { symbol, rate } of results) {
        this.lastTickAtValue = now;
        this.lastLatencyMsValue = 0;
        this.currentOnTick?.({ symbol, ts: now, last: rate });
      }
    } catch {
      if (!this.polling) return;
      // Poll loi: bao reconnecting, vong poll tiep theo se thu lai.
      this.subject.emit("reconnecting");
    }
  }

  private stopPolling(): void {
    this.polling = false;
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  unsubscribe(): void {
    this.stopPolling();
    this.currentOnTick = null;
    this.currentSymbols = [];
  }
}
