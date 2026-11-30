import { CandleAggregator } from "./candle-aggregator.js";
import type { ServerClock } from "./clock.js";
import type { EventBus } from "./event-bus.js";
import { goldMarketStatus } from "./gold-market-hours.js";
import { filterWeekendFillerCandles } from "./weekend-filler.js";
import type { Candle, IMarketDataProvider, ProviderStatus, SourceLight, Tick } from "./types.js";

/** Re-export de code cu (test, engine) van import tu day duoc. */
export { goldMarketStatus } from "./gold-market-hours.js";

/**
 * Market Data Hub — Giai doan 1 (doc muc 5, 6, 12: TC-01/TC-10/TC-11).
 * Giu nen M1 goc, dung nen theo price mode, tu va gap khi mat mang,
 * theo doi do tre / den trang thai nguon, tam dung canh bao khi thi
 * truong dong cua hoac provider down. Chay trong Node, khong goi mang.
 */

export type PriceMode = "bid" | "mid" | "last";

export interface SourceState {
  symbol: string;
  light: SourceLight;
  latencyMs: number | null;
  lastTickAt: number | null;
  marketClosed: boolean;
  providerStatus: ProviderStatus;
  /**
   * HOTFIX #2 (ADR-0032): true khi lan preload lich su gan nhat that
   * bai (history() throw) — chart chi co nen live tu luc mo app.
   * Engine doc co nay de hien note "chua tai duoc lich su" thay vi
   * im lang; false khi preload thanh cong hoac khong preload.
   */
  historyFailed: boolean;
}

/**
 * Trang thai thi truong vang — xem gold-market-hours.ts (GĐ6, ADR-0025).
 * Giu lai day de doc muc 12 (TC-01/TC-10/TC-11) van dung: gio dong cua
 * thi truong vang (XAUUSD/XAGUSD) theo gio UTC, dong cua tu thu Sau
 * 22:00 UTC den Chu nhat 22:00 UTC (quy tac don gian hoa GĐ1).
 */

/** Khoang gap chua va: [from, to] la moc mo nen M1 placeholder (bao gom ca 2 dau). */
interface Gap {
  from: number;
  to: number;
}

interface SymbolState {
  provider: IMarketDataProvider;
  priceMode: PriceMode;
  m1: Candle[];
  gaps: Gap[];
  providerStatus: ProviderStatus;
  light: SourceLight;
  latencyMs: number | null;
  lastTickAt: number | null;
  unsubscribeTick: (() => void) | null;
  unsubscribeStatus: (() => void) | null;
  /** HOTFIX #2 (ADR-0032): true khi lan preload lich su gan nhat that bai. */
  historyFailed: boolean;
}

const MIN_MS = 60_000;

function defaultPriceMode(symbol: string): PriceMode {
  return symbol === "XAUUSD" || symbol === "XAGUSD" ? "bid" : "last";
}

export class MarketDataHub {
  private readonly symbols = new Map<string, SymbolState>();
  private readonly historyCount: number;
  private readonly preloadHistory: boolean;
  private readonly priceModeFor?: (symbol: string) => PriceMode;

  constructor(
    private readonly bus: EventBus,
    private readonly clock: ServerClock,
    opts?: {
      priceModeFor?: (symbol: string) => PriceMode;
      historyCount?: number;
      /**
       * Tai lich su M1 truoc khi subscribe (FR-02). Dat false khi chay
       * replay: de tick tu dung toan bo nen, tranh viec lich su tai
       * truoc chua cac phut ma tick replay se phat lai (tick cho phut
       * da co trong lich su se bi bo qua vi "tre").
       * HOTFIX #2 (ADR-0032): gia tri nay la mac dinh cho moi lan
       * start(); start() nhan them opts.preloadHistory de quyet dinh
       * theo tung lan start (engine: live = true, demo replay = false).
       */
      preloadHistory?: boolean;
    },
  ) {
    this.priceModeFor = opts?.priceModeFor;
    this.historyCount = opts?.historyCount ?? 5000;
    this.preloadHistory = opts?.preloadHistory ?? true;
  }

  /**
   * Khoi dong symbol: connect provider, dong bo clock, tai lich su M1
   * (neu preload), roi subscribe tick.
   *
   * HOTFIX #2 (ADR-0032): preload duoc quyet dinh theo tung lan start
   * qua opts.preloadHistory (mac dinh = gia tri constructor) — engine
   * truyen true o live, false o demo replay. Loi history thi tiep tuc
   * voi rong, khong throw (TC-10: mat mang luc khoi dong), NHUNG ghi
   * lai state.historyFailed = true de UI hien note "chua tai duoc
   * lich su" thay vi im lang nhu truoc.
   */
  async start(
    symbol: string,
    provider: IMarketDataProvider,
    opts?: { preloadHistory?: boolean },
  ): Promise<void> {
    this.stop(symbol);
    const state: SymbolState = {
      provider,
      priceMode: this.priceModeFor?.(symbol) ?? defaultPriceMode(symbol),
      m1: [],
      gaps: [],
      providerStatus: "down",
      light: "red",
      latencyMs: null,
      lastTickAt: null,
      unsubscribeTick: null,
      unsubscribeStatus: null,
      historyFailed: false,
    };
    this.symbols.set(symbol, state);
    // Dang ky status$ TRUOC connect() de khong lo event "connected" dau tien.
    state.unsubscribeStatus = provider.status$.subscribe((s) => {
      void this.onStatus(symbol, s);
    });
    try {
      await provider.connect();
    } catch (err) {
      this.stop(symbol);
      throw err;
    }
    // Dong bo dong ho voi gio server (NFR-07, lech <= 1s). Loi sync
    // khong lam fail start — clock giu offset hien tai (mac dinh 0
    // = gio may). Luu y: Twelve Data serverTime() ton 1 credit/call
    // nen chi dong bo 1 lan luc start, khong dong bo dinh ky.
    try {
      await this.clock.sync(() => provider.serverTime());
    } catch {
      // Giu offset hien tai.
    }
    const now = this.clock.now();
    const preload = opts?.preloadHistory ?? this.preloadHistory;
    if (preload) {
      try {
        const hist = await provider.history(symbol, "1m", now - this.historyCount * MIN_MS, now);
        // Loc nen filler cuoi tuan cua vang truoc khi dua vao chi bao
        // (GĐ6, ADR-0025 — weekend-filler.ts): nen filler trong lich su
        // troi nhu nen that, lam lech chi bao de quy.
        const { kept } = filterWeekendFillerCandles(symbol, hist);
        state.m1 = [...kept].sort((a, b) => a.ts - b.ts).map((c) => ({ ...c, closed: true }));
        state.historyFailed = false;
      } catch {
        // Loi history thi tiep tuc voi rong, khong throw (TC-10: mat mang luc khoi dong).
        // HOTFIX #2 (ADR-0032): danh dau that bai de UI hien note, dung im lang.
        state.m1 = [];
        state.historyFailed = true;
      }
    }
    state.unsubscribeTick = provider.subscribe([symbol], (t) => this.onTick(symbol, t));
  }

  stop(symbol: string): void {
    const state = this.symbols.get(symbol);
    if (!state) return;
    state.unsubscribeTick?.();
    state.unsubscribeStatus?.();
    this.symbols.delete(symbol);
  }

  /**
   * Nen M1 da luu gop thanh khung N phut (gom ca nen dang chay).
   * Rieng M1 tra truc tiep ban sao nen da luu de giu co missing /
   * gapFilled / closed — CandleAggregator.aggregate tao nen moi va
   * danh mat cac co nay.
   */
  candles(symbol: string, timeframeMinutes: number): Candle[] {
    const state = this.symbols.get(symbol);
    if (!state) return [];
    if (timeframeMinutes === 1) return state.m1.map((c) => ({ ...c }));
    const out = CandleAggregator.aggregate(state.m1, timeframeMinutes);
    // Lan co missing / gapFilled tu nen M1 thanh phan sang nen gop:
    // nen gop chua bat ky phut nao thieu du lieu thi danh dau missing,
    // neu cac phut thieu da duoc va xong thi danh dau gapFilled.
    const bucketMs = timeframeMinutes * MIN_MS;
    for (const agg of out) {
      const parts = state.m1.filter((c) => c.ts >= agg.ts && c.ts < agg.ts + bucketMs);
      if (parts.some((c) => c.missing === true && c.gapFilled !== true)) {
        agg.missing = true;
      } else if (parts.some((c) => c.gapFilled === true)) {
        agg.gapFilled = true;
      }
    }
    const lastM1 = state.m1[state.m1.length - 1];
    const lastOut = out[out.length - 1];
    if (lastM1 && !lastM1.closed && lastOut) lastOut.closed = false;
    return out;
  }

  currentCandle(symbol: string, timeframeMinutes: number): Candle | null {
    const all = this.candles(symbol, timeframeMinutes);
    const last = all[all.length - 1];
    return last ? { ...last } : null;
  }

  getSourceState(symbol: string): SourceState {
    const state = this.symbols.get(symbol);
    const marketClosed = goldMarketStatus(symbol, this.clock.now()) === "closed";
    if (!state) {
      return {
        symbol,
        light: "red",
        latencyMs: null,
        lastTickAt: null,
        marketClosed,
        providerStatus: "down",
        historyFailed: false,
      };
    }
    return {
      symbol,
      light: state.light,
      latencyMs: state.latencyMs,
      lastTickAt: state.lastTickAt,
      marketClosed,
      providerStatus: state.providerStatus,
      historyFailed: state.historyFailed,
    };
  }

  isDataReliable(symbol: string, candleTs: number): boolean {
    const state = this.symbols.get(symbol);
    // GD4 (ghi chu GD1): symbol chua tung start() thi khong co du lieu that
    // nao de tin — tra false thay vi true (truoc day mac dinh true).
    if (!state) return false;
    if (state.providerStatus === "down") return false;
    const c = state.m1.find((x) => x.ts === candleTs);
    if (c && c.missing === true && c.gapFilled !== true) return false;
    return true;
  }

  marketStatus(symbol: string, nowMs?: number): "open" | "closed" {
    return goldMarketStatus(symbol, nowMs ?? this.clock.now());
  }

  alertsPaused(symbol: string, nowMs?: number): boolean {
    const state = this.symbols.get(symbol);
    if (state?.providerStatus === "down") return true;
    return this.marketStatus(symbol, nowMs) === "closed";
  }

  // ---- Tick / nen ----

  private priceForTick(tick: Tick, mode: PriceMode): number {
    if (mode === "bid") return tick.bid ?? tick.last;
    if (mode === "mid") {
      return tick.bid !== undefined && tick.ask !== undefined
        ? (tick.bid + tick.ask) / 2
        : tick.last;
    }
    return tick.last;
  }

  private computeLight(state: SymbolState): SourceLight {
    if (state.providerStatus === "down") return "red";
    if (state.providerStatus === "reconnecting") return "yellow";
    if (state.latencyMs !== null && state.latencyMs > 1000) return "yellow";
    return "green";
  }

  private emitSourceStatus(symbol: string, state: SymbolState): void {
    this.bus.emit("source:status", {
      symbol,
      light: state.light,
      latencyMs: state.latencyMs,
    });
  }

  private onTick(symbol: string, tick: Tick): void {
    const state = this.symbols.get(symbol);
    if (!state) return;
    this.bus.emit("tick", tick);
    state.latencyMs = Math.max(0, Date.now() - tick.ts);
    state.lastTickAt = tick.ts;
    const prevLight = state.light;
    state.light = this.computeLight(state);
    if (state.light !== prevLight) this.emitSourceStatus(symbol, state);

    const price = this.priceForTick(tick, state.priceMode);
    const bucket = Math.floor(tick.ts / MIN_MS) * MIN_MS;
    const vol = tick.volume ?? 0;
    const last = state.m1[state.m1.length - 1];
    if (!last) {
      const cur: Candle = {
        ts: bucket,
        o: price,
        h: price,
        l: price,
        c: price,
        v: vol,
        closed: false,
      };
      state.m1.push(cur);
      this.bus.emit("candle:update", { ...cur });
      return;
    }
    if (bucket === last.ts) {
      // Cung bucket: cap nhat nen dang chay (nen lich su vua tai ve
      // cho phut hien tai duoc mo lai thanh nen chay).
      if (last.missing === true) {
        last.o = price;
        last.h = price;
        last.l = price;
        last.c = price;
        last.v = vol;
        last.missing = undefined;
      } else {
        last.h = Math.max(last.h, price);
        last.l = Math.min(last.l, price);
        last.c = price;
        last.v += vol;
      }
      last.closed = false;
      this.bus.emit("candle:update", { ...last });
      return;
    }
    if (bucket < last.ts) return; // Tick tre, da qua bucket hien tai: bo qua.
    if (!last.closed) {
      last.closed = true;
      this.bus.emit("candle:close", { ...last });
    }
    if (bucket > last.ts + MIN_MS) {
      const prevClose = last.c;
      for (let b = last.ts + MIN_MS; b < bucket; b += MIN_MS) {
        const ph: Candle = {
          ts: b,
          o: prevClose,
          h: prevClose,
          l: prevClose,
          c: prevClose,
          v: 0,
          closed: true,
          missing: true,
        };
        state.m1.push(ph);
        this.bus.emit("candle:close", { ...ph });
      }
      this.recordGap(state, last.ts + MIN_MS, bucket - MIN_MS);
    }
    const cur: Candle = {
      ts: bucket,
      o: price,
      h: price,
      l: price,
      c: price,
      v: vol,
      closed: false,
    };
    state.m1.push(cur);
    this.bus.emit("candle:update", { ...cur });
  }

  private recordGap(state: SymbolState, from: number, to: number): void {
    const lastGap = state.gaps[state.gaps.length - 1];
    if (lastGap && lastGap.to + MIN_MS === from) {
      lastGap.to = to;
    } else {
      state.gaps.push({ from, to });
    }
  }

  // ---- Trang thai provider / va gap ----

  private async onStatus(symbol: string, status: ProviderStatus): Promise<void> {
    const state = this.symbols.get(symbol);
    if (!state) return;
    const prevStatus = state.providerStatus;
    const prevLight = state.light;
    state.providerStatus = status;
    state.light = this.computeLight(state);
    if (state.light !== prevLight || status !== prevStatus) {
      this.emitSourceStatus(symbol, state);
    }
    if (status === "connected" && prevStatus !== "connected" && state.gaps.length > 0) {
      await this.patchGaps(symbol, state);
    }
  }

  private async patchGaps(symbol: string, state: SymbolState): Promise<void> {
    const gaps = state.gaps;
    state.gaps = [];
    const patched: Candle[] = [];
    for (const gap of gaps) {
      let real: Candle[];
      try {
        const fetched = await state.provider.history(symbol, "1m", gap.from, gap.to);
        // Cung loc filler nhu luc preload (GĐ6, ADR-0025): nen filler
        // trong khoang va khong duoc tro thanh nen "that" da va.
        real = filterWeekendFillerCandles(symbol, fetched).kept;
      } catch {
        state.gaps.push(gap);
        continue;
      }
      const byTs = new Map(real.map((c) => [c.ts, c] as const));
      for (let i = 0; i < state.m1.length; i++) {
        const c = state.m1[i];
        if (!c || c.ts < gap.from || c.ts > gap.to || c.missing !== true) continue;
        const r = byTs.get(c.ts);
        if (!r) continue;
        const fixed: Candle = {
          ts: r.ts,
          o: r.o,
          h: r.h,
          l: r.l,
          c: r.c,
          v: r.v,
          closed: true,
          gapFilled: true,
        };
        state.m1[i] = fixed;
        patched.push(fixed);
      }
      // Gap nao history khong tra ve: placeholder giu nguyen, ghi lai gap con.
      for (const g of this.remainingGaps(state, gap.from, gap.to)) state.gaps.push(g);
    }
    if (patched.length > 0) {
      this.bus.emit("candle:patched", { symbol, timeframe: "M1", candles: patched });
    }
  }

  private remainingGaps(state: SymbolState, from: number, to: number): Gap[] {
    const out: Gap[] = [];
    let start: number | null = null;
    let prev = -1;
    for (const c of state.m1) {
      if (c.ts < from || c.ts > to) continue;
      if (c.missing === true) {
        if (start === null) start = c.ts;
        prev = c.ts;
      } else if (start !== null) {
        out.push({ from: start, to: prev });
        start = null;
      }
    }
    if (start !== null) out.push({ from: start, to: prev });
    return out;
  }
}
