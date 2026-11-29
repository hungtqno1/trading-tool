import { describe, expect, it } from "vitest";
import { MultiSourceAggregator, defaultSymbolSourceConfig } from "./multi-source.js";
import type { MultiSourceEventSink, SymbolSourceConfig } from "./multi-source.js";
import type { Candle, IMarketDataProvider, ObservableLike, ProviderStatus, Tick } from "./types.js";

/** FakeProvider: status + tick dieu khien duoc, dem so lan subscribe. */
class FakeProvider implements IMarketDataProvider {
  private readonly observers = new Set<(s: ProviderStatus) => void>();
  private tickHandler: ((t: Tick) => void) | null = null;
  subscribeCalls = 0;
  status: ProviderStatus = "down";

  constructor(readonly id: string) {}

  get status$(): ObservableLike<ProviderStatus> {
    return {
      subscribe: (obs) => {
        this.observers.add(obs);
        return () => {
          this.observers.delete(obs);
        };
      },
    };
  }

  emitStatus(s: ProviderStatus): void {
    this.status = s;
    for (const o of [...this.observers]) o(s);
  }

  emitTick(t: Tick): void {
    this.tickHandler?.(t);
  }

  async symbols(): Promise<string[]> {
    return ["XAUUSD", "BTCUSDT"];
  }

  async connect(): Promise<void> {}

  subscribe(_symbols: string[], onTick: (t: Tick) => void): () => void {
    this.subscribeCalls++;
    this.tickHandler = onTick;
    return () => {
      this.tickHandler = null;
    };
  }

  async history(): Promise<Candle[]> {
    return [];
  }

  async serverTime(): Promise<number> {
    return Date.now();
  }
}

/** Sink ghi lai event de kiem tra. */
class RecordingSink implements MultiSourceEventSink {
  readonly events: { event: string; payload: unknown }[] = [];

  emit(event: string, payload: unknown): void {
    this.events.push({ event, payload });
  }

  of(event: string): unknown[] {
    return this.events.filter((e) => e.event === event).map((e) => e.payload);
  }
}

const T0 = Date.UTC(2026, 10, 30, 12, 0, 0);

function goldConfig(): SymbolSourceConfig {
  return {
    symbol: "XAUUSD",
    primary: "twelvedata",
    fallbacks: ["alltick", "oanda"],
    divergenceUnit: "pips",
    divergenceThreshold: 5,
    pipSize: 0.1,
  };
}

function coinConfig(): SymbolSourceConfig {
  return {
    symbol: "BTCUSDT",
    primary: "binance",
    fallbacks: ["alltick"],
    divergenceUnit: "pct",
    divergenceThreshold: 0.1,
    pipSize: 0.0001,
  };
}

function setup(configs: SymbolSourceConfig[]) {
  const sink = new RecordingSink();
  const providers = [
    new FakeProvider("binance"),
    new FakeProvider("twelvedata"),
    new FakeProvider("alltick"),
    new FakeProvider("oanda"),
  ];
  const byId = new Map(providers.map((p) => [p.id, p] as const));
  const agg = new MultiSourceAggregator(providers, configs, sink, () => T0);
  return { sink, providers, byId, agg };
}

describe("defaultSymbolSourceConfig — mac dinh theo ADR-0002", () => {
  it("vang: chinh twelvedata, lech theo pip (5 pip, pip 0.1)", () => {
    const cfg = defaultSymbolSourceConfig("XAUUSD", ["binance", "twelvedata", "alltick"]);
    expect(cfg.primary).toBe("twelvedata");
    expect(cfg.fallbacks).toEqual(["binance", "alltick"]);
    expect(cfg.divergenceUnit).toBe("pips");
    expect(cfg.divergenceThreshold).toBe(5);
    expect(cfg.pipSize).toBe(0.1);
  });

  it("coin: chinh binance, lech theo % (0.1%)", () => {
    const cfg = defaultSymbolSourceConfig("BTCUSDT", ["binance", "twelvedata"]);
    expect(cfg.primary).toBe("binance");
    expect(cfg.fallbacks).toEqual(["twelvedata"]);
    expect(cfg.divergenceUnit).toBe("pct");
    expect(cfg.divergenceThreshold).toBe(0.1);
  });

  it("provider mac dinh vang mat thi lay provider dau tien; khong co provider thi throw", () => {
    const cfg = defaultSymbolSourceConfig("XAUUSD", ["binance", "alltick"]);
    expect(cfg.primary).toBe("binance");
    expect(() => defaultSymbolSourceConfig("XAUUSD", [])).toThrow();
  });
});

describe("divergence — doi chieu gia, khong gop gia trung binh", () => {
  it("vang: lech 6 pip (> 5) thi emit source:divergence, dung nguong thi khong", () => {
    const { sink, byId, agg } = setup([goldConfig()]);
    agg.start();
    // Vang lay bid de so sanh (ADR-0002).
    byId.get("twelvedata")?.emitTick({ symbol: "XAUUSD", ts: T0, bid: 4000.0, last: 4000.0 });
    byId.get("alltick")?.emitTick({ symbol: "XAUUSD", ts: T0, bid: 4000.5, last: 4000.5 });
    expect(sink.of("source:divergence")).toHaveLength(0); // dung 5 pip
    byId.get("alltick")?.emitTick({ symbol: "XAUUSD", ts: T0, bid: 4000.6, last: 4000.6 });
    const events = sink.of("source:divergence");
    expect(events).toHaveLength(1);
    const payload = events[0] as {
      symbol: string;
      primary: string;
      secondary: string;
      diffPips: number | null;
      diffPct: number | null;
    };
    expect(payload.symbol).toBe("XAUUSD");
    expect(payload.primary).toBe("twelvedata");
    expect(payload.secondary).toBe("alltick");
    expect(payload.diffPips).toBeCloseTo(6, 9);
    expect(payload.diffPct).toBeNull();
    expect(agg.divergedSecondaries("XAUUSD")).toEqual(["alltick"]);
    // Gia chuan van la gia nguon chinh — khong phai trung binh 2 nguon.
    expect(agg.activePrice("XAUUSD")?.price).toBe(4000.0);
    agg.stop();
  });

  it("lech keo dai khong spam event; tro ve duoi nguong thi emit resolved 1 lan", () => {
    const { sink, byId, agg } = setup([goldConfig()]);
    agg.start();
    byId.get("twelvedata")?.emitTick({ symbol: "XAUUSD", ts: T0, bid: 4000.0, last: 4000.0 });
    for (let i = 0; i < 3; i++) {
      byId.get("alltick")?.emitTick({ symbol: "XAUUSD", ts: T0 + i, bid: 4001.0, last: 4001.0 });
    }
    expect(sink.of("source:divergence")).toHaveLength(1);
    byId.get("alltick")?.emitTick({ symbol: "XAUUSD", ts: T0, bid: 4000.2, last: 4000.2 });
    expect(sink.of("source:divergence-resolved")).toHaveLength(1);
    expect(agg.divergedSecondaries("XAUUSD")).toEqual([]);
    agg.stop();
  });

  it("coin: lech 0.2% (> 0.1%) thi emit, diffPct dung, diffPips null", () => {
    const { sink, byId, agg } = setup([coinConfig()]);
    agg.start();
    byId.get("binance")?.emitTick({ symbol: "BTCUSDT", ts: T0, last: 100_000 });
    byId.get("alltick")?.emitTick({ symbol: "BTCUSDT", ts: T0, last: 100_200 });
    const events = sink.of("source:divergence");
    expect(events).toHaveLength(1);
    const payload = events[0] as { diffPct: number | null; diffPips: number | null };
    expect(payload.diffPct).toBeCloseTo(0.2, 9);
    expect(payload.diffPips).toBeNull();
    agg.stop();
  });
});

describe("failover — chinh down thi chuyen nguon phu, hoi phuc thi quay ve", () => {
  it("twelvedata down -> alltick; twelvedata hoi phuc -> quay ve ngay (khong hysteresis)", () => {
    const { sink, byId, agg } = setup([goldConfig()]);
    agg.start();
    const twelve = byId.get("twelvedata") as FakeProvider;
    const alltick = byId.get("alltick") as FakeProvider;
    twelve.emitStatus("connected");
    alltick.emitStatus("connected");
    expect(agg.activeProvider("XAUUSD")).toBe("twelvedata");
    twelve.emitStatus("down");
    expect(agg.activeProvider("XAUUSD")).toBe("alltick");
    const failovers = sink.of("source:failover") as {
      from: string;
      to: string;
      reason: string;
    }[];
    expect(failovers).toHaveLength(1);
    expect(failovers[0]).toMatchObject({
      from: "twelvedata",
      to: "alltick",
      reason: "primary-down",
    });
    twelve.emitStatus("connected");
    expect(agg.activeProvider("XAUUSD")).toBe("twelvedata");
    const failovers2 = sink.of("source:failover") as { reason: string }[];
    expect(failovers2).toHaveLength(2);
    expect(failovers2[1]?.reason).toBe("primary-recovered");
    agg.stop();
  });

  it("fallback dang dung cung down thi chuyen fallback tiep theo theo thu tu uu tien", () => {
    const { sink, byId, agg } = setup([goldConfig()]);
    agg.start();
    const twelve = byId.get("twelvedata") as FakeProvider;
    const alltick = byId.get("alltick") as FakeProvider;
    const oanda = byId.get("oanda") as FakeProvider;
    twelve.emitStatus("connected");
    alltick.emitStatus("connected");
    oanda.emitStatus("connected");
    twelve.emitStatus("down");
    expect(agg.activeProvider("XAUUSD")).toBe("alltick");
    alltick.emitStatus("down");
    expect(agg.activeProvider("XAUUSD")).toBe("oanda");
    expect(sink.of("source:failover")).toHaveLength(2);
    agg.stop();
  });

  it("tat ca down thi emit source:unavailable 1 lan, active giu ve chinh", () => {
    const { sink, byId, agg } = setup([goldConfig()]);
    agg.start();
    const twelve = byId.get("twelvedata") as FakeProvider;
    const alltick = byId.get("alltick") as FakeProvider;
    twelve.emitStatus("connected");
    alltick.emitStatus("connected");
    twelve.emitStatus("down");
    expect(agg.activeProvider("XAUUSD")).toBe("alltick");
    alltick.emitStatus("down");
    expect(agg.activeProvider("XAUUSD")).toBe("twelvedata");
    expect(sink.of("source:unavailable")).toHaveLength(1);
    // Down tiep khong spam unavailable.
    (byId.get("oanda") as FakeProvider).emitStatus("down");
    expect(sink.of("source:unavailable")).toHaveLength(1);
    agg.stop();
  });
});

describe("vong doi — start/stop, cau hinh sai", () => {
  it("start 2 lan khong subscribe trung; stop xong thi status/tick khong con tac dung", () => {
    const { byId, agg } = setup([goldConfig()]);
    agg.start();
    agg.start();
    const twelve = byId.get("twelvedata") as FakeProvider;
    expect(twelve.subscribeCalls).toBe(1);
    expect(agg.isStarted).toBe(true);
    agg.stop();
    expect(agg.isStarted).toBe(false);
    twelve.emitStatus("connected");
    expect(agg.getState("XAUUSD")?.statuses["twelvedata"]).toBe("down");
  });

  it("config nhac provider khong ton tai thi throw; nguong <= 0 thi throw", () => {
    const sink = new RecordingSink();
    const providers = [new FakeProvider("binance")];
    expect(() => new MultiSourceAggregator(providers, [goldConfig()], sink)).toThrow(/twelvedata/);
    const bad = { ...goldConfig(), divergenceThreshold: 0 };
    expect(
      () =>
        new MultiSourceAggregator(
          [new FakeProvider("twelvedata"), new FakeProvider("alltick")],
          [bad],
          sink,
        ),
    ).toThrow();
  });

  it("getState tra trang thai day du; symbol la tra null", () => {
    const { byId, agg } = setup([goldConfig()]);
    agg.start();
    (byId.get("twelvedata") as FakeProvider).emitStatus("connected");
    const state = agg.getState("XAUUSD");
    expect(state).toMatchObject({ symbol: "XAUUSD", primary: "twelvedata", active: "twelvedata" });
    expect(state?.statuses["twelvedata"]).toBe("connected");
    expect(agg.getState("BTCUSDT")).toBeNull();
    expect(agg.activeProvider("BTCUSDT")).toBeNull();
    agg.stop();
  });
});
