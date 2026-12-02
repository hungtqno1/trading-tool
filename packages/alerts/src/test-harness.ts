import { EventBus, MarketDataHub, ServerClock } from "@goldpulse/core";
import type { AlertBusPayload, Candle, Tick } from "@goldpulse/core";
import { MemoryReplayProvider } from "../../providers/src/memory-replay.js";
import { AlertEngine } from "./engine.js";
import type { DataGate, IndicatorValuesProvider } from "./engine.js";
import type { IndicatorSnapshot } from "./evaluator.js";
import { RuleStore } from "./rules.js";
import type { AlertRule } from "./types.js";

export const MIN = 60_000;
/** Thu Hai 30/11/2026 12:00 UTC — vang mo cua. */
export const MONDAY_NOON = Date.UTC(2026, 10, 30, 12, 0, 0);
/** Thu Bay 28/11/2026 12:00 UTC — vang dong cua cuoi tuan. */
export const SATURDAY_NOON = Date.UTC(2026, 10, 28, 12, 0, 0);

/**
 * Fixture 1 nen / 1 giay: MemoryReplayProvider phat 1 tick/nen nen moi
 * fixture candle la 1 tick (ts = moc giay, gia = close). Hub gom cac tick
 * nay thanh nen M1 roi M5/M1 theo khung test. Toc do 0 = phat dong bo.
 */
export function secondCandles(startTs: number, prices: number[]): Candle[] {
  return prices.map((p, i) => ({
    ts: startTs + i * 1000,
    o: p,
    h: p,
    l: p,
    c: p,
    v: 1,
    closed: true,
  }));
}

/** Gia theo giay: segments [tu giay thu i, gia] — gia doi tai moc segment. */
export function priceSeries(totalSec: number, segments: [number, number][], base = 3660): number[] {
  const out: number[] = [];
  for (let i = 0; i < totalSec; i++) {
    let p = base;
    for (const [from, price] of segments) {
      if (i >= from) p = price;
    }
    out.push(p);
  }
  return out;
}

export interface TestValuesOptions {
  /** Nguong gia -> rsi.value 70 (tren) / 30 (duoi). Mac dinh 3670. */
  threshold?: number;
  atr?: number;
  /** Chi bao phu them (vd. {"ema-cloud": {slow: 3670}} cho test du phong). */
  extraIndicators?: IndicatorSnapshot;
}

export class TestValuesProvider implements IndicatorValuesProvider {
  private price = 0;
  private prevPrice: number | null = null;
  private indicators: IndicatorSnapshot = {};
  private prevIndicators: IndicatorSnapshot = {};
  private hasPrice = false;
  /** Lich su tick gan nhat (gia + chi bao sau moi tick), de rewind prev luc close. */
  private readonly recent: { price: number; indicators: IndicatorSnapshot }[] = [];
  private readonly threshold: number;
  private readonly atrValue: number | null;
  private readonly extra: IndicatorSnapshot;

  constructor(opts: TestValuesOptions = {}) {
    this.threshold = opts.threshold ?? 3670;
    this.atrValue = opts.atr ?? 5;
    this.extra = opts.extraIndicators ?? {};
  }

  /** Tick moi nhat: gia + chi bao suy tu gia (rsi 70/30 quanh nguong). */
  noteTick(t: Tick): void {
    this.setPrice(t.last);
    this.recent.push({ price: this.price, indicators: this.indicators });
    if (this.recent.length > 4) this.recent.shift();
  }

  /**
   * Nen dang chay (update): gia hien tai = close cua nen, NHUNG KHONG
   * dich prev — prev la gia tri tick truoc, noteTick da dich truoc do
   * (dich 2 lan se lam prevPrice === price, hong crossAbove/Below).
   */
  noteCandle(c: Candle): void {
    this.price = c.c;
    this.hasPrice = true;
    this.indicators = {
      ...this.extra,
      rsi: { value: c.c > this.threshold ? 70 : 30, ma: 50 },
    };
  }

  /**
   * Nen vua dong (close): gia hien tai = gia commit (close nen). Prev
   * phai la tick TRUOC tick cuoi cua nen — vi tick cuoi tao ra chinh gia
   * commit (prev === current se lam du phong gap khong thu hep, cross
   * khong xay ra). Lich su tick luc nay: [..., tick ap cuoi nen cu,
   * tick cuoi nen cu (= commit), tick dau nen moi] nen prev la phan tu
   * thu 3 tu duoi len. Lich su ngan thi giu prev hien tai.
   */
  noteCandleClose(c: Candle): void {
    const prevTick = this.recent[this.recent.length - 3];
    this.price = c.c;
    this.hasPrice = true;
    this.indicators = {
      ...this.extra,
      rsi: { value: c.c > this.threshold ? 70 : 30, ma: 50 },
    };
    if (prevTick !== undefined) {
      this.prevPrice = prevTick.price;
      this.prevIndicators = prevTick.indicators;
    }
  }

  private setPrice(p: number): void {
    this.prevPrice = this.hasPrice ? this.price : null;
    this.prevIndicators = this.hasPrice ? this.indicators : {};
    this.price = p;
    this.hasPrice = true;
    this.indicators = {
      ...this.extra,
      rsi: { value: p > this.threshold ? 70 : 30, ma: 50 },
    };
  }

  getSnapshot(): {
    indicators: IndicatorSnapshot;
    prevIndicators: IndicatorSnapshot;
    price: number;
    prevPrice: number | null;
    atr: number | null;
  } {
    return {
      indicators: this.indicators,
      prevIndicators: this.prevIndicators,
      price: this.price,
      prevPrice: this.prevPrice,
      atr: this.atrValue,
    };
  }
}

/** DataGate noi vao MarketDataHub that (gio mo phong = timestamp tick). */
export class HubDataGate implements DataGate {
  constructor(
    private readonly hub: MarketDataHub,
    private readonly now: () => number | undefined,
  ) {}

  isReliable(symbol: string, candleTs: number): boolean {
    // V11-1 (D-9): truyen gio mo phong vao Hub de danh gia stale
    // theo gio replay (khong dung wall-clock — tick fixture o qua khu).
    return this.hub.isDataReliable(symbol, candleTs, this.now());
  }

  paused(symbol: string): boolean {
    return this.hub.alertsPaused(symbol, this.now());
  }

  hasRealData(symbol: string): boolean {
    return this.hub.candles(symbol, 1).some((c) => c.missing !== true);
  }
}

export interface HarnessOptions {
  fixture: Candle[];
  symbol?: string;
  rules: AlertRule[];
  tfMinutes?: number;
  /** Toc do replay (ms/nen); 0 = phat dong bo toan bo trong setup(). */
  speedMs?: number;
  valuesOptions?: TestValuesOptions;
  /** Goi moi tick (dung de chen simulateDisconnect giua phien). */
  onTick?: (t: Tick, count: number) => void;
}

/**
 * Day du lieu replay -> Hub -> engine.
 * Hub chi phat nen M1 tren bus; harness gom lai thanh nen theo khung cua
 * rule (hub.candles) va dua vao engine.onCandleUpdate/onCandleClose —
 * nen den engine la nen that do Hub gom tu tick replay, khong phai nen
 * tu che. Moi tick tuong ung dung 1 lan danh gia tren nen dang chay.
 */
export class ReplayHarness {
  readonly bus = new EventBus();
  readonly clock = new ServerClock();
  readonly hub: MarketDataHub;
  readonly replay: MemoryReplayProvider;
  readonly engine: AlertEngine;
  readonly store: RuleStore;
  readonly values: TestValuesProvider;
  readonly pre: AlertBusPayload[] = [];
  readonly confirm: AlertBusPayload[] = [];
  readonly cancel: AlertBusPayload[] = [];
  lastTickTs: number | null = null;
  private lastTfTs: number | null = null;
  private tickCount = 0;
  private readonly tfMinutes: number;
  private readonly symbol: string;
  private readonly onTickHook?: (t: Tick, count: number) => void;
  /**
   * V11-1: moc "hien tai" mo phong ghi de lastTickTs (dung cho test
   * stale — gia lap thoi gian troi qua ma khong co tick moi). null
   * thi dung lastTickTs nhu cu.
   */
  private simulatedNowMs: number | null = null;

  constructor(opts: HarnessOptions) {
    this.symbol = opts.symbol ?? "XAUUSD";
    this.tfMinutes = opts.tfMinutes ?? 5;
    this.onTickHook = opts.onTick;
    this.hub = new MarketDataHub(this.bus, this.clock, { preloadHistory: false });
    this.store = new RuleStore(opts.rules);
    this.values = new TestValuesProvider(opts.valuesOptions ?? {});
    const gate = new HubDataGate(this.hub, () => this.simulatedNow());
    this.engine = new AlertEngine({
      rules: this.store,
      bus: this.bus,
      values: this.values,
      gate,
      // V11-4a (D-22): noi dong ho wall-clock cua engine vao dong ho mo
      // phong cua harness (mac dinh = lastTickTs) — neu de Date.now mac
      // dinh, tick fixture o qua khu luon bi coi la stale (tuoi ~ngay)
      // va khong bao gio co PRE. setSimulatedNow() dung de gia lap
      // thoi gian troi qua ma khong co tick moi (test PRE stale).
      now: () => this.simulatedNow() ?? Date.now(),
    });
    this.replay = new MemoryReplayProvider(opts.fixture, this.symbol, opts.speedMs ?? 0);
    this.bus.on("alert:pre", (p) => this.pre.push(p));
    this.bus.on("alert:confirm", (p) => this.confirm.push(p));
    this.bus.on("alert:cancel", (p) => this.cancel.push(p));
  }

  /** Moc "hien tai" mo phong cho gate: ghi de (test stale) hoac lastTickTs. */
  simulatedNow(): number | undefined {
    return this.simulatedNowMs ?? this.lastTickTs ?? undefined;
  }

  /** Dat / xoa moc "hien tai" mo phong (test stale: tien thoi gian ma khong co tick). */
  setSimulatedNow(ms: number | null): void {
    this.simulatedNowMs = ms;
  }

  /** Dang ky listener truoc roi moi hub.start() de khong lo tick nao. */
  async setup(): Promise<void> {
    this.engine.start();
    this.bus.on("tick", (t) => {
      this.lastTickTs = t.ts;
      this.tickCount += 1;
      this.values.noteTick(t);
      this.onTickHook?.(t, this.tickCount);
    });
    this.bus.on("candle:update", () => this.forwardTfCandles());
    await this.hub.start(this.symbol, this.replay);
  }

  private forwardTfCandles(): void {
    const all = this.hub.candles(this.symbol, this.tfMinutes);
    const current = all[all.length - 1];
    if (current === undefined) return;
    if (this.lastTfTs !== null && current.ts !== this.lastTfTs) {
      // Dong tat ca nen da qua (thuong 1 nen; nhay thoi gian co the nhieu nen).
      for (const bar of all) {
        if (bar.ts >= this.lastTfTs && bar.ts < current.ts) {
          this.values.noteCandleClose(bar);
          this.engine.onCandleClose(bar);
        }
      }
    }
    this.lastTfTs = current.ts;
    this.values.noteCandle(current);
    this.engine.onCandleUpdate(current);
  }

  async teardown(): Promise<void> {
    this.engine.stop();
    this.hub.stop(this.symbol);
  }

  /** Cho replay phat het tick (chi dung khi speedMs > 0). */
  async waitForReplayDone(timeoutMs = 15000): Promise<void> {
    const start = Date.now();
    while (this.replay.getEmittedCount() < this.replay.getTotalTicks()) {
      if (Date.now() - start > timeoutMs) {
        throw new Error("Replay khong chay het trong thoi gian cho");
      }
      await new Promise((r) => setTimeout(r, 10));
    }
    // Cho cac xu ly bat dong bo cuoi (vd. patchGaps sau reconnect) xong.
    await new Promise((r) => setTimeout(r, 50));
  }
}
