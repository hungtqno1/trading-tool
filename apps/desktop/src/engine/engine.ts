import {
  EventBus,
  MarketDataHub,
  ServerClock,
  type Candle,
  type IMarketDataProvider,
} from "@goldpulse/core";
// Import truc tiep tu file module (KHONG dung barrel "@goldpulse/providers"):
// barrel export ca replay.ts — module chi chay Node vi import "node:fs" —
// lam hong build browser (Vite). Chi 2 provider nay duoc dung o desktop.
import { BinanceProvider } from "@goldpulse/providers/src/binance.js";
import { MemoryReplayProvider } from "@goldpulse/providers/src/memory-replay.js";
import { useAppStore, type SourceMode } from "../store.js";
import { loadDemoCandles } from "./demo-data.js";

/**
 * Engine GD3 muc 2 — noi store <-> Hub/provider, singleton.
 * Demo: MemoryReplayProvider + fixture, Hub preloadHistory false,
 * toc do 50 ms/nen. Live: Binance cho coin; vang/bac (XAUUSD/XAGUSD)
 * chi qua Twelve Data KHI CO KEY — GD3 chua co co che nhap/luu key
 * (key thuoc Windows Credential Manager, NFR-08, man Cai dat la GD5)
 * nen vang live luon bao thieu key (den do + note), KHONG tu dung
 * du lieu khac ma khong ghi ro.
 */

export const MISSING_TWELVE_DATA_KEY_NOTE =
  "Chưa có key Twelve Data — vàng chưa lấy được dữ liệu live";
export const DEMO_NOTE = "Dữ liệu mẫu (demo) — không phải giá thật";

const GOLD_SYMBOLS = new Set(["XAUUSD", "XAGUSD"]);
const DEMO_SPEED_MS_PER_BAR = 50;

export interface EngineHandle {
  hub: MarketDataHub;
  bus: EventBus;
  clock: ServerClock;
  startSymbol(symbol: string): Promise<void>;
  stopSymbol(symbol: string): void;
  candles(symbol: string, timeframeMinutes: number): Candle[];
  /** Gio hien tai de tinh dem nguoc: live = clock.now(), demo = gio mo phong cua replay. */
  nowMs(): number;
  /** Demo da phat het fixture chua (chi demo). */
  demoFinished(): boolean;
  replayDemo(): void; // phat lai demo tu dau
  setSourceMode(mode: SourceMode): Promise<void>;
  onCandlesChanged(cb: () => void): () => void; // goi khi candle:update/close/patched
  dispose(): void;
}

function isTauri(): boolean {
  try {
    return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  } catch {
    return false;
  }
}

class Engine implements EngineHandle {
  readonly hub: MarketDataHub;
  readonly bus = new EventBus();
  readonly clock = new ServerClock();
  private mode: SourceMode;
  private readonly running = new Map<string, IMarketDataProvider>();
  private readonly replays = new Map<string, MemoryReplayProvider>();
  private demoCandles: Candle[] | null = null;
  private readonly candleChangedCbs = new Set<() => void>();
  private readonly unsubscribes: (() => void)[] = [];
  private readonly timer: ReturnType<typeof setInterval>;
  private syncChain: Promise<void> = Promise.resolve();
  private lastSyncKey = "";
  private disposed = false;

  constructor() {
    this.hub = new MarketDataHub(this.bus, this.clock, { preloadHistory: false });
    this.mode = isTauri() ? "live" : "demo";
    if (useAppStore.getState().sourceMode !== this.mode) {
      useAppStore.getState().setSourceMode(this.mode);
    }

    this.unsubscribes.push(
      this.bus.on("tick", (t) => {
        useAppStore.getState().setWatchTick(t.symbol, t.last, t.ts);
      }),
      this.bus.on("source:status", (p) => {
        this.refreshSourceState(p.symbol);
      }),
      this.bus.on("candle:update", () => this.notifyCandlesChanged()),
      this.bus.on("candle:close", () => this.notifyCandlesChanged()),
      this.bus.on("candle:patched", () => this.notifyCandlesChanged()),
    );
    this.unsubscribes.push(useAppStore.subscribe(() => void this.requestSync()));

    this.timer = setInterval(() => {
      if (this.disposed) return;
      useAppStore.getState().setServerNow(this.clock.now());
      for (const symbol of this.wantedSymbols()) this.refreshSourceState(symbol);
    }, 1000);

    void this.requestSync();
  }

  async startSymbol(symbol: string): Promise<void> {
    if (this.disposed || this.running.has(symbol)) return;
    if (this.mode === "live" && GOLD_SYMBOLS.has(symbol)) {
      // GD3 chua co key Twelve Data — bao thieu key, khong khoi provider.
      this.refreshSourceState(symbol);
      return;
    }
    const provider = this.createProvider(symbol);
    try {
      await this.hub.start(symbol, provider);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Lỗi kết nối";
      useAppStore.getState().setSourceState(symbol, {
        light: "red",
        latencyMs: null,
        providerStatus: "down",
        marketClosed: this.hub.marketStatus(symbol) === "closed",
        note: `Lỗi kết nối — ${message}`,
      });
      return;
    }
    this.running.set(symbol, provider);
    if (provider instanceof MemoryReplayProvider) this.replays.set(symbol, provider);
    this.refreshSourceState(symbol);
  }

  stopSymbol(symbol: string): void {
    if (!this.running.has(symbol)) return;
    this.hub.stop(symbol);
    this.running.delete(symbol);
    this.replays.delete(symbol);
  }

  candles(symbol: string, timeframeMinutes: number): Candle[] {
    return this.hub.candles(symbol, timeframeMinutes);
  }

  nowMs(): number {
    if (this.mode !== "demo") return this.clock.now();
    const first = this.replays.values().next().value as MemoryReplayProvider | undefined;
    return first ? first.getSimulatedTime() : this.clock.now();
  }

  demoFinished(): boolean {
    if (this.mode !== "demo" || this.replays.size === 0) return false;
    for (const p of this.replays.values()) {
      if (p.getTotalTicks() === 0 || p.getEmittedCount() < p.getTotalTicks()) return false;
    }
    return true;
  }

  replayDemo(): void {
    if (this.mode !== "demo") return;
    const symbols = [...this.running.keys()];
    for (const symbol of symbols) this.stopSymbol(symbol);
    void this.requestSync();
  }

  async setSourceMode(mode: SourceMode): Promise<void> {
    if (this.mode === mode && useAppStore.getState().sourceMode === mode) return;
    useAppStore.getState().setSourceMode(mode);
    await this.requestSync();
  }

  onCandlesChanged(cb: () => void): () => void {
    this.candleChangedCbs.add(cb);
    return () => {
      this.candleChangedCbs.delete(cb);
    };
  }

  dispose(): void {
    this.disposed = true;
    clearInterval(this.timer);
    for (const unsub of this.unsubscribes) unsub();
    this.unsubscribes.length = 0;
    for (const symbol of [...this.running.keys()]) this.stopSymbol(symbol);
    this.candleChangedCbs.clear();
  }

  // ---- noi bo ----

  private createProvider(symbol: string): IMarketDataProvider {
    if (this.mode === "demo") {
      if (!this.demoCandles) this.demoCandles = loadDemoCandles();
      return new MemoryReplayProvider(this.demoCandles, symbol, DEMO_SPEED_MS_PER_BAR);
    }
    return new BinanceProvider({ symbols: [symbol] });
  }

  /** Symbol cua cac cell dang hien (theo layout). */
  private wantedSymbols(): string[] {
    const state = useAppStore.getState();
    const visible = state.cells.slice(0, state.layout);
    const out: string[] = [];
    for (const cell of visible) {
      if (!out.includes(cell.symbol)) out.push(cell.symbol);
    }
    return out;
  }

  private noteFor(symbol: string): string {
    if (this.mode === "demo") return DEMO_NOTE;
    if (GOLD_SYMBOLS.has(symbol)) return MISSING_TWELVE_DATA_KEY_NOTE;
    return "";
  }

  private refreshSourceState(symbol: string): void {
    const hubState = this.hub.getSourceState(symbol);
    let light = hubState.light;
    let latencyMs = hubState.latencyMs;
    if (this.mode === "demo") {
      // Demo: tick.ts la gio gia lap (fixture qua khu) nen do tre wall-clock
      // (Date.now() - tick.ts) vo nghia — luon > 1000 ms -> den vang sai.
      // Do tre demo = null (StatusBar hien "—"); den xanh khi replay dang
      // chay, vang khi da phat het fixture (du lieu cu, phat lai de xem tiep).
      latencyMs = null;
      const replay = this.replays.get(symbol);
      if (hubState.providerStatus === "down") {
        light = "red";
      } else if (
        replay !== undefined &&
        replay.getTotalTicks() > 0 &&
        replay.getEmittedCount() >= replay.getTotalTicks()
      ) {
        light = "yellow";
      } else {
        light = "green";
      }
    }
    useAppStore.getState().setSourceState(symbol, {
      light,
      latencyMs,
      providerStatus: hubState.providerStatus,
      marketClosed: hubState.marketClosed,
      note: this.noteFor(symbol),
    });
  }

  private notifyCandlesChanged(): void {
    for (const cb of [...this.candleChangedCbs]) cb();
  }

  private requestSync(): Promise<void> {
    const run = this.syncChain.then(() => this.syncNow());
    this.syncChain = run.catch(() => undefined);
    return run;
  }

  private async syncNow(): Promise<void> {
    if (this.disposed) return;
    const state = useAppStore.getState();
    const wanted = this.wantedSymbols();
    const key = `${state.sourceMode}|${wanted.join(",")}`;
    if (key === this.lastSyncKey) return;
    this.lastSyncKey = key;
    if (state.sourceMode !== this.mode) {
      this.mode = state.sourceMode;
      for (const symbol of [...this.running.keys()]) this.stopSymbol(symbol);
    }
    for (const symbol of [...this.running.keys()]) {
      if (!wanted.includes(symbol)) this.stopSymbol(symbol);
    }
    for (const symbol of wanted) {
      if (!this.running.has(symbol)) {
        // Vang live khong co provider that — van can note thieu key.
        if (this.mode === "live" && GOLD_SYMBOLS.has(symbol)) {
          this.refreshSourceState(symbol);
          continue;
        }
        await this.startSymbol(symbol);
      }
    }
    // Vang live: lam moi note thieu key cho cac ma vang trong cell.
    if (this.mode === "live") {
      for (const symbol of wanted) {
        if (GOLD_SYMBOLS.has(symbol)) this.refreshSourceState(symbol);
      }
    }
  }
}

let instance: EngineHandle | null = null;

/** Tao singleton engine (goi 1 lan o main.tsx). Goi lai tra ve instance cu. */
export function createEngine(): EngineHandle {
  if (instance) return instance;
  instance = new Engine();
  return instance;
}

/** Tra singleton; throw neu chua createEngine() — nhom D dung de goi setSourceMode/replayDemo. */
export function getEngine(): EngineHandle {
  if (!instance) throw new Error("Engine chua duoc tao — goi createEngine() o main.tsx truoc");
  return instance;
}
