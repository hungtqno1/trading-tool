import type { IMarketDataProvider, ProviderStatus, Tick } from "./types.js";

/**
 * Tong hop da nguon — mo rong da nguon (doc muc 5, 6; ADR-0002).
 *
 * QUY TAC BAT BUOC (xem ADR-0006):
 * - Vang khong co san tap trung: KHONG gop bua gia cac nguon thanh mot
 *   gia trung binh. Gia chuan de dung nen / lam chi bao luon la gia cua
 *   nguon chinh (nguoi dung chon nguon trung broker). Nguon phu chi
 *   dung de doi chieu, bao lech va fallback khi nguon chinh down.
 * - Moi symbol co mot nguon chinh cau hinh duoc (mac dinh ADR-0002:
 *   Binance cho coin, Twelve Data cho vang); cac nguon con lai lam
 *   doi chieu theo thu tu uu tien cau hinh duoc.
 *
 * Event phat ra (da dinh kieu trong GoldPulseEvents, event-bus.ts — GĐ6, ADR-0025):
 * - "source:divergence": lech gia nguon phu so voi nguon chinh vuot nguong.
 * - "source:divergence-resolved": lech gia tro ve duoi nguong.
 * - "source:failover": chuyen nguon dang dung (chinh down / chinh hoi phuc).
 * - "source:unavailable": khong con nguon nao connected cho symbol.
 *
 * Module nhan vao cac provider da connect san (khong tu tao provider),
 * khong goi mang truc tiep, khong dat lenh giao dich.
 */

export type DivergenceUnit = "pips" | "pct";

export interface SymbolSourceConfig {
  symbol: string;
  /** Provider id lam nguon chinh (vd. "binance", "twelvedata"). */
  primary: string;
  /** Cac provider id doi chieu / fallback, theo thu tu uu tien giam dan. */
  fallbacks: string[];
  /** Don vi nguong lech: "pips" cho vang/forex, "pct" (%) cho coin. */
  divergenceUnit: DivergenceUnit;
  /** Nguong lech: so pip (neu unit = "pips") hoac % (neu unit = "pct"). */
  divergenceThreshold: number;
  /** Gia tri 1 pip, chi dung khi unit = "pips" (vd. XAUUSD = 0.1). */
  pipSize: number;
}

/** Nguong lech mac dinh: vang 5 pip, coin 0.1%. */
export const DEFAULT_GOLD_DIVERGENCE_PIPS = 5;
export const DEFAULT_COIN_DIVERGENCE_PCT = 0.1;
/** Pip mac dinh: XAUUSD 0.1 USD, XAGUSD 0.01 USD, forex 0.0001. */
export const DEFAULT_PIP_SIZE_XAUUSD = 0.1;
export const DEFAULT_PIP_SIZE_XAGUSD = 0.01;
export const DEFAULT_PIP_SIZE_FOREX = 0.0001;

export interface DivergencePayload {
  symbol: string;
  primary: string;
  secondary: string;
  primaryPrice: number;
  secondaryPrice: number;
  /** Lech tinh theo pip (chi co gia tri khi unit = "pips"). */
  diffPips: number | null;
  /** Lech tinh theo % so voi gia nguon chinh (chi co gia tri khi unit = "pct"). */
  diffPct: number | null;
  ts: number;
}

export interface FailoverPayload {
  symbol: string;
  from: string;
  to: string;
  reason: "primary-down" | "active-down" | "primary-recovered";
  ts: number;
}

export interface SourceUnavailablePayload {
  symbol: string;
  lastActive: string;
  ts: number;
}

/**
 * Khe cam nhan event. EventBus thoa man kieu nay ve mat cau truc
 * (emit nhan string — method bivariant); cac event source:* da co
 * kieu day du trong GoldPulseEvents (event-bus.ts, GĐ6, ADR-0025),
 * nen truyen EventBus that lam sink van duoc kiem tra kieu o cho goi
 * emit cu the. Giu sink dang rong de test dung fake sink don gian.
 */
export interface MultiSourceEventSink {
  emit(event: string, payload: unknown): void;
}

export interface SymbolSourceState {
  symbol: string;
  primary: string;
  active: string;
  statuses: Record<string, ProviderStatus>;
  diverged: string[];
}

function isGold(symbol: string): boolean {
  return symbol === "XAUUSD" || symbol === "XAGUSD";
}

function isCoin(symbol: string): boolean {
  return /USDT$|USDC$|BUSD$|USD$/.test(symbol) && !isGold(symbol);
}

function defaultPipSize(symbol: string): number {
  if (symbol === "XAUUSD") return DEFAULT_PIP_SIZE_XAUUSD;
  if (symbol === "XAGUSD") return DEFAULT_PIP_SIZE_XAGUSD;
  return DEFAULT_PIP_SIZE_FOREX;
}

/**
 * Config mac dinh cho mot symbol theo ADR-0002: Binance cho coin,
 * Twelve Data cho vang. Fallback = cac provider id con lai theo thu
 * tu truyen vao. Neu provider mac dinh khong co trong danh sach thi
 * lay provider dau tien lam nguon chinh.
 */
export function defaultSymbolSourceConfig(
  symbol: string,
  providerIds: readonly string[],
): SymbolSourceConfig {
  const first = providerIds[0];
  if (first === undefined) {
    throw new Error(`Can it nhat 1 provider de cau hinh nguon cho ${symbol}`);
  }
  const preferred = isCoin(symbol) ? "binance" : isGold(symbol) ? "twelvedata" : first;
  const primary = providerIds.includes(preferred) ? preferred : first;
  const fallbacks = providerIds.filter((id) => id !== primary);
  if (isGold(symbol)) {
    return {
      symbol,
      primary,
      fallbacks,
      divergenceUnit: "pips",
      divergenceThreshold: DEFAULT_GOLD_DIVERGENCE_PIPS,
      pipSize: defaultPipSize(symbol),
    };
  }
  return {
    symbol,
    primary,
    fallbacks,
    divergenceUnit: "pct",
    divergenceThreshold: DEFAULT_COIN_DIVERGENCE_PCT,
    pipSize: defaultPipSize(symbol),
  };
}

interface PricePoint {
  price: number;
  ts: number;
}

interface SymbolRuntime {
  config: SymbolSourceConfig;
  statuses: Map<string, ProviderStatus>;
  prices: Map<string, PricePoint>;
  active: string;
  diverged: Set<string>;
  unavailableEmitted: boolean;
}

export class MultiSourceAggregator {
  private readonly providersById = new Map<string, IMarketDataProvider>();
  private readonly runtimes = new Map<string, SymbolRuntime>();
  private readonly unsubscribes: (() => void)[] = [];
  private started = false;

  constructor(
    providers: readonly IMarketDataProvider[],
    configs: readonly SymbolSourceConfig[],
    private readonly sink: MultiSourceEventSink,
    private readonly now: () => number = () => Date.now(),
  ) {
    for (const p of providers) {
      if (this.providersById.has(p.id)) {
        throw new Error(`Trung provider id: ${p.id}`);
      }
      this.providersById.set(p.id, p);
    }
    for (const config of configs) {
      const ids = [config.primary, ...config.fallbacks];
      for (const id of ids) {
        if (!this.providersById.has(id)) {
          throw new Error(`Symbol ${config.symbol}: khong co provider "${id}"`);
        }
      }
      if (config.divergenceThreshold <= 0) {
        throw new Error(`Symbol ${config.symbol}: nguong lech phai > 0`);
      }
      if (config.divergenceUnit === "pips" && config.pipSize <= 0) {
        throw new Error(`Symbol ${config.symbol}: pipSize phai > 0 khi don vi la pips`);
      }
      const statuses = new Map<string, ProviderStatus>();
      for (const id of ids) statuses.set(id, "down");
      this.runtimes.set(config.symbol, {
        config,
        statuses,
        prices: new Map<string, PricePoint>(),
        active: config.primary,
        diverged: new Set<string>(),
        unavailableEmitted: false,
      });
    }
  }

  /** Bat dau theo doi status + tick cua moi provider cho moi symbol. Goi 2 lan khong tac dung. */
  start(): void {
    if (this.started) return;
    this.started = true;
    // Status cua provider dung chung cho moi symbol no phuc vu.
    for (const provider of this.providersById.values()) {
      const unsub = provider.status$.subscribe((s) => this.onStatus(provider.id, s));
      this.unsubscribes.push(unsub);
    }
    for (const [symbol, runtime] of this.runtimes) {
      const ids = [runtime.config.primary, ...runtime.config.fallbacks];
      for (const id of ids) {
        const provider = this.providersById.get(id);
        if (!provider) continue;
        const unsub = provider.subscribe([symbol], (tick) => this.onTick(symbol, id, tick));
        this.unsubscribes.push(unsub);
      }
    }
  }

  /** Dung theo doi: huy toan bo subscription status + tick. */
  stop(): void {
    for (const unsub of this.unsubscribes) unsub();
    this.unsubscribes.length = 0;
    this.started = false;
  }

  get isStarted(): boolean {
    return this.started;
  }

  /** Provider dang dung de lay gia chuan cho symbol (chinh, hoac fallback khi chinh down). */
  activeProvider(symbol: string): string | null {
    return this.runtimes.get(symbol)?.active ?? null;
  }

  primaryProvider(symbol: string): string | null {
    return this.runtimes.get(symbol)?.config.primary ?? null;
  }

  /** Gia moi nhat cua mot provider cho symbol (gia dung de doi chieu). */
  latestPrice(symbol: string, providerId: string): PricePoint | null {
    const p = this.runtimes.get(symbol)?.prices.get(providerId);
    return p === undefined ? null : { ...p };
  }

  /** Gia chuan hien tai: gia moi nhat cua nguon dang active. */
  activePrice(symbol: string): PricePoint | null {
    const runtime = this.runtimes.get(symbol);
    if (!runtime) return null;
    return this.latestPrice(symbol, runtime.active);
  }

  /** Cac nguon phu dang lech vuot nguong so voi nguon chinh. */
  divergedSecondaries(symbol: string): string[] {
    const runtime = this.runtimes.get(symbol);
    return runtime ? [...runtime.diverged] : [];
  }

  getState(symbol: string): SymbolSourceState | null {
    const runtime = this.runtimes.get(symbol);
    if (!runtime) return null;
    const statuses: Record<string, ProviderStatus> = {};
    for (const [id, s] of runtime.statuses) statuses[id] = s;
    return {
      symbol,
      primary: runtime.config.primary,
      active: runtime.active,
      statuses,
      diverged: [...runtime.diverged],
    };
  }

  // ---- Noi bo ----

  /** Gia dung de so sanh: vang lay bid (giong MT5, theo ADR-0002), coin lay gia khop. */
  private priceForTick(symbol: string, tick: Tick): number {
    if (isGold(symbol)) return tick.bid ?? tick.last;
    return tick.last;
  }

  private onTick(symbol: string, providerId: string, tick: Tick): void {
    const runtime = this.runtimes.get(symbol);
    if (!runtime) return;
    runtime.prices.set(providerId, { price: this.priceForTick(symbol, tick), ts: tick.ts });
    this.checkDivergence(symbol, runtime);
  }

  private checkDivergence(symbol: string, runtime: SymbolRuntime): void {
    const primaryPrice = runtime.prices.get(runtime.config.primary);
    if (!primaryPrice || primaryPrice.price === 0) return;
    for (const secondary of runtime.config.fallbacks) {
      const point = runtime.prices.get(secondary);
      if (!point) continue;
      const rawDiff = point.price - primaryPrice.price;
      const diffPips =
        runtime.config.divergenceUnit === "pips" ? rawDiff / runtime.config.pipSize : null;
      const diffPct =
        runtime.config.divergenceUnit === "pct" ? (rawDiff / primaryPrice.price) * 100 : null;
      const magnitude = diffPips ?? diffPct ?? 0;
      const isDiverged = Math.abs(magnitude) > runtime.config.divergenceThreshold;
      const wasDiverged = runtime.diverged.has(secondary);
      if (isDiverged && !wasDiverged) {
        runtime.diverged.add(secondary);
        const payload: DivergencePayload = {
          symbol,
          primary: runtime.config.primary,
          secondary,
          primaryPrice: primaryPrice.price,
          secondaryPrice: point.price,
          diffPips,
          diffPct,
          ts: this.now(),
        };
        this.sink.emit("source:divergence", payload);
      } else if (!isDiverged && wasDiverged) {
        runtime.diverged.delete(secondary);
        const payload: DivergencePayload = {
          symbol,
          primary: runtime.config.primary,
          secondary,
          primaryPrice: primaryPrice.price,
          secondaryPrice: point.price,
          diffPips,
          diffPct,
          ts: this.now(),
        };
        this.sink.emit("source:divergence-resolved", payload);
      }
    }
  }

  private onStatus(providerId: string, status: ProviderStatus): void {
    for (const [symbol, runtime] of this.runtimes) {
      if (!runtime.statuses.has(providerId)) continue;
      runtime.statuses.set(providerId, status);
      this.reevaluateActive(symbol, runtime, providerId);
    }
  }

  /**
   * Chon lai nguon active khi status doi:
   * - Nguon chinh connected -> quay ve chinh ngay (khong co hysteresis, xem ADR-0006).
   * - Nguon active down -> fallback connected dau tien theo thu tu uu tien.
   * - Khong con nguon nao connected -> giu active = chinh (gia chuan),
   *   emit "source:unavailable" 1 lan cho toi khi co nguon tro lai.
   */
  private reevaluateActive(symbol: string, runtime: SymbolRuntime, changedId: string): void {
    const primaryStatus = runtime.statuses.get(runtime.config.primary);
    if (primaryStatus === "connected" && runtime.active !== runtime.config.primary) {
      const from = runtime.active;
      runtime.active = runtime.config.primary;
      runtime.unavailableEmitted = false;
      const payload: FailoverPayload = {
        symbol,
        from,
        to: runtime.config.primary,
        reason: "primary-recovered",
        ts: this.now(),
      };
      this.sink.emit("source:failover", payload);
      return;
    }
    if (primaryStatus === "connected") {
      runtime.unavailableEmitted = false;
      return;
    }
    const activeStatus = runtime.statuses.get(runtime.active);
    if (activeStatus === "connected") return;
    for (const id of runtime.config.fallbacks) {
      if (runtime.statuses.get(id) === "connected") {
        const from = runtime.active;
        runtime.active = id;
        runtime.unavailableEmitted = false;
        const payload: FailoverPayload = {
          symbol,
          from,
          to: id,
          reason: from === runtime.config.primary ? "primary-down" : "active-down",
          ts: this.now(),
        };
        this.sink.emit("source:failover", payload);
        return;
      }
    }
    // Khong con nguon nao connected.
    if (runtime.active !== runtime.config.primary) runtime.active = runtime.config.primary;
    if (!runtime.unavailableEmitted) {
      runtime.unavailableEmitted = true;
      const payload: SourceUnavailablePayload = {
        symbol,
        lastActive: changedId,
        ts: this.now(),
      };
      this.sink.emit("source:unavailable", payload);
    }
  }
}
