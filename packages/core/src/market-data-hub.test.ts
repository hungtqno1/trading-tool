import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CandleAggregator } from "./candle-aggregator.js";
import { EventBus } from "./event-bus.js";
import { ServerClock } from "./clock.js";
import {
  DEFAULT_STALE_THRESHOLD_MS,
  MarketDataHub,
  SILVER_POLL_INTERVAL_FORBIDDEN_MS,
  SILVER_POLL_INTERVAL_MS,
  goldMarketStatus,
} from "./market-data-hub.js";
import type { ContractSpec } from "./contract-specs.js";
import type { VolumeKind } from "./data-quality.js";
import { staleFeedTicks, zeroVolumeCandles } from "./fixtures/v11-1-replay.js";
import type {
  Candle,
  DiagnosticEventPayload,
  HistoryTimeframe,
  IMarketDataProvider,
  ObservableLike,
  ProviderStatus,
  Tick,
  WsCloseInfo,
} from "./types.js";
import { isWeekendFillerCandle } from "./weekend-filler.js";
import { ReplayProvider } from "../../providers/src/replay.js";

const FIXTURES = fileURLToPath(new URL("../../../fixtures/", import.meta.url));
const DAY_START = Date.UTC(2026, 10, 27, 0, 0, 0); // thu Sau 27/11/2026 00:00 UTC
const MIN = 60_000;
// Thu Hai 30/11/2026 — thi truong vang mo cua, dung de tach rieng
// anh huong cua "provider down" khoi anh huong cua "dong cua cuoi tuan".
const MONDAY = Date.UTC(2026, 10, 30, 12, 0, 0);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function readCsv(path: string): Candle[] {
  const raw = readFileSync(path, "utf-8");
  return raw
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "" && !l.startsWith("ts,"))
    .map((line) => {
      const [ts, o, h, l, c, v] = line.split(",").map(Number) as [
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      return { ts, o, h, l, c, v, closed: true };
    });
}

/** FakeProvider: ticks + status dieu khien duoc, history tra du lieu cho truoc. */
class FakeProvider implements IMarketDataProvider {
  readonly id: string = "fake";
  /** V11-1: volumeKind khai bao (test gan nhan nen); undefined -> Hub mac dinh "unknown". */
  volumeKind?: VolumeKind;
  private readonly observers = new Set<(s: ProviderStatus) => void>();
  private tickHandler: ((t: Tick) => void) | null = null;
  historyData: Candle[] = [];
  // V11-1b: ghi them tf — start() gio goi them history H1/H4/D1.
  historyCalls: { tf: string; from: number; to: number }[] = [];
  /** history() throw neu true (test loi preload, HOTFIX #2 ADR-0032). */
  historyThrows = false;
  /** serverTime() tra gia tri nay neu dat; null thi tra Date.now(). */
  serverTimeValue: number | null = null;
  /** serverTime() throw neu true (test loi dong bo clock). */
  serverTimeThrows = false;
  /** Hotfix WS (ADR-0050): thong tin dong socket gan nhat (test gan nhan). */
  lastClose?: WsCloseInfo | null;
  /** Hotfix watchdog im lang WS (§10): reason cua lan forceClose gan nhat (test kiem tra). */
  forceCloseReason: string | null = null;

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
    for (const o of [...this.observers]) o(s);
  }

  emitTick(t: Tick): void {
    this.tickHandler?.(t);
  }

  /** Hotfix watchdog im lang WS (§10): chi ghi nhan reason (test kiem tra Hub co goi). */
  forceClose(reason: string): void {
    this.forceCloseReason = reason;
  }

  async symbols(): Promise<string[]> {
    return ["XAUUSD", "BTCUSDT"];
  }

  async connect(): Promise<void> {
    // Khong tu emit status — test dieu khien bang emitStatus().
  }

  subscribe(_symbols: string[], onTick: (t: Tick) => void): () => void {
    this.tickHandler = onTick;
    return () => {
      this.tickHandler = null;
    };
  }

  async history(_symbol: string, _tf: "1m", from: number, to: number): Promise<Candle[]> {
    this.historyCalls.push({ tf: _tf, from, to });
    if (this.historyThrows) throw new Error("fake history loi");
    return this.historyData.filter((c) => c.ts >= from && c.ts <= to).map((c) => ({ ...c }));
  }

  async serverTime(): Promise<number> {
    if (this.serverTimeThrows) throw new Error("fake serverTime loi");
    return this.serverTimeValue ?? Date.now();
  }
}

/** FakeProvider mang id "twelvedata" — de test ghi nhan credit (L3). */
class FakeTwelveProvider extends FakeProvider {
  override readonly id = "twelvedata" as const;
}

function makeHub(opts?: {
  priceModeFor?: (s: string) => "bid" | "mid" | "last";
  historyCount?: number;
  preloadHistory?: boolean;
}) {
  const bus = new EventBus();
  const clock = new ServerClock();
  const hub = new MarketDataHub(bus, clock, opts);
  return { bus, clock, hub };
}

describe("TC-01 — gop M1 -> M9 khop ky vong (1440 nen ngay 27/11)", () => {
  it("Doc 1440 nen M1 tu CSV, aggregate M9 ra 160 nen khop file ky vong", () => {
    const m1 = readCsv(`${FIXTURES}xauusd_m1_1day.csv`).filter(
      (c) => c.ts >= DAY_START && c.ts <= DAY_START + 1439 * MIN,
    );
    expect(m1).toHaveLength(1440);
    expect(m1[0]?.ts).toBe(DAY_START);
    expect(m1[1439]?.ts).toBe(DAY_START + 1439 * MIN);

    const m9 = CandleAggregator.aggregate(m1, 9);
    expect(m9).toHaveLength(160);
    expect(m9[0]?.ts).toBe(Date.UTC(2026, 10, 27, 0, 0, 0));

    const expected = readCsv(`${FIXTURES}xauusd_m9_expected.csv`);
    expect(expected).toHaveLength(160);
    for (let i = 0; i < 160; i++) {
      const got = m9[i];
      const exp = expected[i];
      expect(got?.ts).toBe(exp?.ts);
      expect(got?.o).toBeCloseTo(exp?.o ?? 0, 2);
      expect(got?.h).toBeCloseTo(exp?.h ?? 0, 2);
      expect(got?.l).toBeCloseTo(exp?.l ?? 0, 2);
      expect(got?.c).toBeCloseTo(exp?.c ?? 0, 2);
      expect(got?.v).toBeCloseTo(exp?.v ?? 0, 2);
    }
  });

  it("Replay 1 ngay M1 qua Hub -> M9 khop file ky vong (end-to-end)", async () => {
    const { hub } = makeHub({ preloadHistory: false });
    const replay = new ReplayProvider(`${FIXTURES}xauusd_m1_1day.csv`, "XAUUSD", 0, {
      ohlcTicks: true,
    });
    await hub.start("XAUUSD", replay);
    // Toc do 0: replay phat dong bo toan bo 1440 tick ngay trong subscribe().
    const m9 = hub.candles("XAUUSD", 9);
    expect(m9).toHaveLength(160);
    const expected = readCsv(`${FIXTURES}xauusd_m9_expected.csv`);
    expect(expected).toHaveLength(160);
    for (let i = 0; i < 160; i++) {
      const got = m9[i];
      const exp = expected[i];
      expect(got?.ts).toBe(exp?.ts);
      expect(got?.o).toBeCloseTo(exp?.o ?? 0, 2);
      expect(got?.h).toBeCloseTo(exp?.h ?? 0, 2);
      expect(got?.l).toBeCloseTo(exp?.l ?? 0, 2);
      expect(got?.c).toBeCloseTo(exp?.c ?? 0, 2);
      expect(got?.v).toBeCloseTo(exp?.v ?? 0, 2);
    }
    await hub.stop("XAUUSD");
  });
});

describe("Dong bo ServerClock (NFR-07)", () => {
  it("start() dong bo clock voi provider.serverTime()", async () => {
    const { clock, hub } = makeHub();
    const provider = new FakeProvider();
    const serverNow = Date.now() + 5000;
    provider.serverTimeValue = serverNow;
    await hub.start("XAUUSD", provider);
    expect(Math.abs(clock.now() - serverNow)).toBeLessThan(1000);
    expect(Math.abs(clock.offset - 5000)).toBeLessThan(1000);
    await hub.stop("XAUUSD");
  });

  it("serverTime() loi thi start van thanh cong, clock giu offset 0", async () => {
    const { clock, hub } = makeHub();
    const provider = new FakeProvider();
    provider.serverTimeThrows = true;
    await hub.start("XAUUSD", provider);
    expect(clock.offset).toBe(0);
    await hub.stop("XAUUSD");
  });
});

describe("TC-10 — mat mang 3 phut roi va gap khi noi lai", () => {
  it("placeholder missing=true + isDataReliable=false, sau khi va gapFilled=true va co event candle:patched", async () => {
    const { bus, hub } = makeHub();
    const provider = new FakeProvider();
    const patched: { symbol: string; timeframe: string; candles: Candle[] }[] = [];
    bus.on("candle:patched", (p) => patched.push(p));
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");

    const base = Math.floor(Date.now() / MIN) * MIN;
    const tick = (ts: number, price: number): Tick => ({
      symbol: "XAUUSD",
      ts,
      bid: price,
      ask: price + 0.5,
      last: price,
      volume: 10,
    });
    provider.emitTick(tick(base, 3669));
    provider.emitTick(tick(base + MIN, 3670));

    // Mat mang: bo qua 3 phut (base+2m, +3m, +4m).
    provider.emitStatus("down");
    expect(hub.getSourceState("XAUUSD").providerStatus).toBe("down");
    expect(hub.getSourceState("XAUUSD").light).toBe("red");
    expect(hub.alertsPaused("XAUUSD", MONDAY)).toBe(true);

    provider.emitTick(tick(base + 5 * MIN, 3671));
    const before = hub.candles("XAUUSD", 1);
    const placeholders = before.filter((c) => c.missing === true);
    expect(placeholders).toHaveLength(3);
    expect(placeholders.map((c) => c.ts)).toEqual([base + 2 * MIN, base + 3 * MIN, base + 4 * MIN]);
    for (const ph of placeholders) {
      expect(ph.o).toBe(3670);
      expect(ph.h).toBe(3670);
      expect(ph.l).toBe(3670);
      expect(ph.c).toBe(3670);
      expect(ph.v).toBe(0);
      expect(ph.closed).toBe(true);
      expect(hub.isDataReliable("XAUUSD", ph.ts)).toBe(false);
    }

    // Noi lai: history tra nen that cho 3 phut thieu.
    provider.historyData = [2, 3, 4].map((k) => ({
      ts: base + k * MIN,
      o: 3670 + k,
      h: 3671 + k,
      l: 3669 + k,
      c: 3670.5 + k,
      v: 25,
      closed: true,
    }));
    provider.emitStatus("connected");
    await sleep(50);

    expect(patched).toHaveLength(1);
    expect(patched[0]?.symbol).toBe("XAUUSD");
    expect(patched[0]?.timeframe).toBe("M1");
    expect(patched[0]?.candles).toHaveLength(3);
    const after = hub.candles("XAUUSD", 1);
    for (const k of [2, 3, 4]) {
      const c = after.find((x) => x.ts === base + k * MIN);
      expect(c?.gapFilled).toBe(true);
      expect(c?.missing).toBeUndefined();
      expect(c?.o).toBe(3670 + k);
      expect(c?.h).toBe(3671 + k);
      expect(c?.l).toBe(3669 + k);
      expect(c?.c).toBe(3670.5 + k);
      expect(hub.isDataReliable("XAUUSD", base + k * MIN)).toBe(true);
    }
    expect(hub.alertsPaused("XAUUSD", MONDAY)).toBe(false);
    await hub.stop("XAUUSD");
  });

  it("gap nao history khong tra ve thi placeholder giu nguyen missing=true", async () => {
    const { bus, hub } = makeHub();
    const patched: Candle[][] = [];
    bus.on("candle:patched", (p) => patched.push(p.candles));
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    const base = Math.floor(Date.now() / MIN) * MIN;
    const tick = (ts: number, price: number): Tick => ({
      symbol: "XAUUSD",
      ts,
      bid: price,
      last: price,
      volume: 5,
    });
    provider.emitTick(tick(base, 3669));
    provider.emitStatus("down");
    provider.emitTick(tick(base + 3 * MIN, 3670)); // nhay qua 2 phut
    expect(hub.candles("XAUUSD", 1).filter((c) => c.missing === true)).toHaveLength(2);
    // History chi tra 1 trong 2 phut thieu.
    provider.historyData = [{ ts: base + MIN, o: 1, h: 2, l: 1, c: 1.5, v: 10, closed: true }];
    provider.emitStatus("connected");
    await sleep(50);
    expect(patched).toHaveLength(1);
    expect(patched[0]).toHaveLength(1);
    const after = hub.candles("XAUUSD", 1);
    expect(after.find((c) => c.ts === base + MIN)?.gapFilled).toBe(true);
    const kept = after.find((c) => c.ts === base + 2 * MIN);
    expect(kept?.missing).toBe(true);
    expect(hub.isDataReliable("XAUUSD", base + 2 * MIN)).toBe(false);
    await hub.stop("XAUUSD");
  });

  it("nen M9 chua phut thieu thi missing=true; sau khi va xong thi gapFilled=true", async () => {
    const { hub } = makeHub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    const bucketStart = Math.floor(Date.now() / (9 * MIN)) * (9 * MIN);
    const tick = (ts: number, price: number): Tick => ({
      symbol: "XAUUSD",
      ts,
      bid: price,
      last: price,
      volume: 5,
    });
    provider.emitTick(tick(bucketStart, 3669));
    provider.emitStatus("down");
    provider.emitTick(tick(bucketStart + 5 * MIN, 3671)); // nhay qua 4 phut trong cung bucket M9
    const m9Before = hub.candles("XAUUSD", 9);
    expect(m9Before).toHaveLength(1);
    expect(m9Before[0]?.ts).toBe(bucketStart);
    expect(m9Before[0]?.missing).toBe(true);
    expect(m9Before[0]?.closed).toBe(false);

    provider.historyData = [1, 2, 3, 4].map((k) => ({
      ts: bucketStart + k * MIN,
      o: 3669 + k,
      h: 3670 + k,
      l: 3668 + k,
      c: 3669.5 + k,
      v: 12,
      closed: true,
    }));
    provider.emitStatus("connected");
    await sleep(50);
    const m9After = hub.candles("XAUUSD", 9);
    expect(m9After).toHaveLength(1);
    expect(m9After[0]?.gapFilled).toBe(true);
    expect(m9After[0]?.missing).toBeUndefined();
    await hub.stop("XAUUSD");
  });
});

describe("TC-11 — gio dong/mo cua thi truong vang", () => {
  it("goldMarketStatus XAUUSD theo UTC, BTCUSDT luon open", () => {
    expect(goldMarketStatus("XAUUSD", Date.UTC(2026, 10, 27, 21, 59))).toBe("open");
    expect(goldMarketStatus("XAUUSD", Date.UTC(2026, 10, 27, 22, 0))).toBe("closed");
    expect(goldMarketStatus("XAUUSD", Date.UTC(2026, 10, 28, 12, 0))).toBe("closed");
    expect(goldMarketStatus("XAUUSD", Date.UTC(2026, 10, 29, 21, 59))).toBe("closed");
    expect(goldMarketStatus("XAUUSD", Date.UTC(2026, 10, 29, 22, 0))).toBe("open");
    expect(goldMarketStatus("XAUUSD", Date.UTC(2026, 10, 30, 9, 0))).toBe("open");
    expect(goldMarketStatus("XAGUSD", Date.UTC(2026, 10, 28, 12, 0))).toBe("closed");
    for (const ts of [
      Date.UTC(2026, 10, 27, 21, 59),
      Date.UTC(2026, 10, 28, 12, 0),
      Date.UTC(2026, 10, 29, 22, 0),
    ]) {
      expect(goldMarketStatus("BTCUSDT", ts)).toBe("open");
    }
  });

  it("Hub.alertsPaused true khi dong cua, marketStatus dung voi fixture weekend", async () => {
    const { hub } = makeHub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    expect(hub.marketStatus("XAUUSD", Date.UTC(2026, 10, 28, 12, 0))).toBe("closed");
    expect(hub.alertsPaused("XAUUSD", Date.UTC(2026, 10, 28, 12, 0))).toBe(true);
    expect(hub.alertsPaused("XAUUSD", MONDAY)).toBe(false);
    expect(hub.alertsPaused("BTCUSDT", Date.UTC(2026, 10, 28, 12, 0))).toBe(false);

    // Fixture weekend: khoi thu Sau 21:00 mo cua, khoi Chu nhat 22:59 mo
    // cua, giua hai khoi (thu Bay) dong cua.
    const weekend = readCsv(`${FIXTURES}xauusd_m1_weekend.csv`);
    expect(weekend).toHaveLength(240);
    const first = weekend[0];
    const last = weekend[weekend.length - 1];
    expect(first).toBeDefined();
    expect(last).toBeDefined();
    if (first && last) {
      expect(first.ts).toBe(Date.UTC(2026, 10, 27, 21, 0));
      expect(hub.marketStatus("XAUUSD", first.ts)).toBe("open");
      expect(last.ts).toBe(Date.UTC(2026, 10, 29, 22, 59));
      expect(hub.marketStatus("XAUUSD", last.ts)).toBe("open");
      expect(hub.marketStatus("XAUUSD", Date.UTC(2026, 10, 28, 12, 0))).toBe("closed");
    }
    await hub.stop("XAUUSD");
  });

  it("Replay fixture weekend qua Hub: 2 khoi du lieu + placeholder cho khoang dong cua", async () => {
    const { hub } = makeHub({ preloadHistory: false });
    const replay = new ReplayProvider(`${FIXTURES}xauusd_m1_weekend.csv`, "XAUUSD", 0);
    await hub.start("XAUUSD", replay);
    const m1 = hub.candles("XAUUSD", 1);
    // Khoi Fri 21:00–22:59 (120 nen) + khoi Sun 21:00–22:59 (120 nen)
    // + placeholder cho 46h dong cua cuoi tuan (Fri 23:00 -> Sun 20:59 = 2760 phut).
    expect(m1).toHaveLength(3000);
    expect(m1.filter((c) => c.missing === true)).toHaveLength(2760);
    expect(m1.find((c) => c.ts === Date.UTC(2026, 10, 27, 21, 0))).toBeDefined();
    expect(m1.find((c) => c.ts === Date.UTC(2026, 10, 29, 21, 0))).toBeDefined();
    expect(m1.find((c) => c.ts === Date.UTC(2026, 10, 29, 21, 0))?.missing).toBeUndefined();
    expect(hub.marketStatus("XAUUSD", Date.UTC(2026, 10, 28, 12, 0))).toBe("closed");
    expect(hub.alertsPaused("XAUUSD", Date.UTC(2026, 10, 28, 12, 0))).toBe(true);
    // V11-1 (D-9): danh gia "mo cua -> khong pause" o moc gan tick
    // cuoi (Chu nhat 22:59 + 5s, van mo cua) thay vi thu Hai 12:00 —
    // tu tick cuoi den thu Hai 12:00 la ~13h im lang trong gio mo
    // cua nen Hub danh stale (dung theo thiet ke), khong phai do
    // thi truong dong.
    expect(hub.alertsPaused("XAUUSD", Date.UTC(2026, 10, 29, 22, 59) + 5_000)).toBe(false);
    await hub.stop("XAUUSD");
  });
});

describe("Den trang thai nguon (source:status)", () => {
  it("connected + tick nhanh -> green; reconnecting -> yellow; down -> red; latency > 1000ms -> yellow", async () => {
    const { bus, hub } = makeHub();
    const lights: string[] = [];
    bus.on("source:status", (p) => lights.push(p.light));
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);

    provider.emitStatus("connected");
    provider.emitTick({ symbol: "XAUUSD", ts: Date.now(), bid: 3669, last: 3669 });
    expect(hub.getSourceState("XAUUSD").light).toBe("green");

    provider.emitStatus("reconnecting");
    expect(hub.getSourceState("XAUUSD").light).toBe("yellow");

    provider.emitStatus("down");
    expect(hub.getSourceState("XAUUSD").light).toBe("red");

    provider.emitStatus("connected");
    provider.emitTick({
      symbol: "XAUUSD",
      ts: Date.now() - 5000,
      bid: 3670,
      last: 3670,
    });
    expect(hub.getSourceState("XAUUSD").light).toBe("yellow");
    expect(hub.getSourceState("XAUUSD").latencyMs ?? 0).toBeGreaterThan(1000);
    expect(lights).toContain("green");
    expect(lights).toContain("yellow");
    expect(lights).toContain("red");
    await hub.stop("XAUUSD");
  });
});

describe("GD4 — isDataReliable voi symbol chua start()", () => {
  it("tra false khi symbol chua tung duoc start(), bat ke candleTs", async () => {
    const { hub } = makeHub();
    expect(hub.isDataReliable("XAUUSD", MONDAY)).toBe(false);
    expect(hub.isDataReliable("BTCUSDT", MONDAY)).toBe(false);
    expect(hub.isDataReliable("ETHUSDT", 0)).toBe(false);
    // start() symbol khac khong lam symbol nay thanh reliable.
    const provider = new FakeProvider();
    await hub.start("BTCUSDT", provider);
    provider.emitStatus("connected");
    expect(hub.isDataReliable("BTCUSDT", MONDAY)).toBe(true);
    expect(hub.isDataReliable("XAUUSD", MONDAY)).toBe(false);
    await hub.stop("BTCUSDT");
  });

  it("tra false tro lai sau khi stop() symbol", async () => {
    const { hub } = makeHub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    expect(hub.isDataReliable("XAUUSD", MONDAY)).toBe(true);
    hub.stop("XAUUSD");
    expect(hub.isDataReliable("XAUUSD", MONDAY)).toBe(false);
  });
});

describe("Price mode", () => {
  it("vang dung bid, coin dung last", async () => {
    const { hub } = makeHub();
    const gold = new FakeProvider();
    await hub.start("XAUUSD", gold);
    gold.emitStatus("connected");
    gold.emitTick({
      symbol: "XAUUSD",
      ts: Date.now(),
      bid: 3669.5,
      ask: 3670.5,
      last: 3680,
    });
    expect(hub.currentCandle("XAUUSD", 1)?.o).toBe(3669.5);
    expect(hub.currentCandle("XAUUSD", 1)?.c).toBe(3669.5);
    await hub.stop("XAUUSD");

    const coin = new FakeProvider();
    await hub.start("BTCUSDT", coin);
    coin.emitStatus("connected");
    coin.emitTick({
      symbol: "BTCUSDT",
      ts: Date.now(),
      bid: 96900,
      ask: 96910,
      last: 97000,
    });
    expect(hub.currentCandle("BTCUSDT", 1)?.o).toBe(97000);
    await hub.stop("BTCUSDT");
  });

  it("mode mid dung (bid+ask)/2, thieu bid/ask thi fallback ve last", async () => {
    const { hub } = makeHub({ priceModeFor: () => "mid" });
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    provider.emitTick({
      symbol: "XAUUSD",
      ts: Date.now(),
      bid: 3669,
      ask: 3671,
      last: 3680,
    });
    expect(hub.currentCandle("XAUUSD", 1)?.o).toBe(3670);

    // Tick khong co bid/ask -> fallback last.
    const base = Math.floor(Date.now() / MIN) * MIN;
    provider.emitTick({ symbol: "XAUUSD", ts: base + MIN, last: 3690 });
    expect(hub.currentCandle("XAUUSD", 1)?.o).toBe(3690);
    await hub.stop("XAUUSD");
  });
});

describe("Placeholder gap khi tick nhay phut", () => {
  it("tick nhay qua 3 phut -> 3 nen missing=true, gia bang gia dong truoc do", async () => {
    const { bus, hub } = makeHub();
    const closes: Candle[] = [];
    bus.on("candle:close", (c) => closes.push(c));
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    const base = Math.floor(Date.now() / MIN) * MIN;
    provider.emitTick({ symbol: "XAUUSD", ts: base, bid: 3669, last: 3669, volume: 10 });
    provider.emitTick({ symbol: "XAUUSD", ts: base + 4 * MIN, bid: 3672, last: 3672 });
    const m1 = hub.candles("XAUUSD", 1);
    expect(m1).toHaveLength(5);
    const placeholders = m1.filter((c) => c.missing === true);
    expect(placeholders).toHaveLength(3);
    for (const ph of placeholders) {
      expect(ph.o).toBe(3669);
      expect(ph.h).toBe(3669);
      expect(ph.l).toBe(3669);
      expect(ph.c).toBe(3669);
      expect(ph.v).toBe(0);
      expect(ph.closed).toBe(true);
    }
    expect(m1[0]?.closed).toBe(true); // nen dau da dong khi sang bucket moi
    expect(m1[4]?.closed).toBe(false); // nen dang chay
    expect(closes.filter((c) => c.missing === true)).toHaveLength(3);
    await hub.stop("XAUUSD");
  });

  it("start() loi history thi tiep tuc voi rong, khong throw", async () => {
    const { hub } = makeHub();
    const provider = new FakeProvider();
    provider.historyData = [];
    // Gia lap history() nem loi.
    provider.history = async () => {
      throw new Error("mang loi");
    };
    await expect(hub.start("XAUUSD", provider)).resolves.toBeUndefined();
    expect(hub.candles("XAUUSD", 1)).toEqual([]);
    await hub.stop("XAUUSD");
  });
});

describe("GĐ6 — loc nen filler cuoi tuan khi preload history (ADR-0025)", () => {
  it("history co chuoi open dong bang thu Bay -> Hub chi giu nen that", async () => {
    const { hub } = makeHub();
    const provider = new FakeProvider();
    // Dong bo clock ve thu Hai 30/11/2026 12:00 UTC de cua so history
    // (5000 phut) bao ca thu Sau 27/11 -> thu Hai 30/11.
    provider.serverTimeValue = MONDAY;
    const live = (ts: number, price: number): Candle => ({
      ts,
      o: price,
      h: price + 0.5,
      l: price - 0.5,
      c: price + 0.2,
      v: 10,
      closed: true,
    });
    const friday: Candle[] = [];
    for (let i = 0; i < 10; i++) {
      friday.push(live(Date.UTC(2026, 10, 27, 12, i, 0), 3669 + i * 0.1));
    }
    // 40 nen filler thu Bay 28/11 00:00–00:39: cung open, close nhich nhe.
    const filler: Candle[] = [];
    for (let i = 0; i < 40; i++) {
      filler.push({
        ts: Date.UTC(2026, 10, 28, 0, i, 0),
        o: 3654.5,
        h: 3654.55,
        l: 3654.5,
        c: 3654.5 + (i % 7) * 0.01,
        v: 5,
        closed: true,
      });
    }
    const monday: Candle[] = [];
    for (let i = 0; i < 5; i++) {
      monday.push(live(Date.UTC(2026, 10, 30, 11, 55 + i, 0), 3670 + i * 0.1));
    }
    provider.historyData = [...friday, ...filler, ...monday];
    await hub.start("XAUUSD", provider);
    const m1 = hub.candles("XAUUSD", 1);
    expect(m1).toHaveLength(15);
    expect(
      m1.some(
        (c) => c.ts >= Date.UTC(2026, 10, 28, 0, 0, 0) && c.ts < Date.UTC(2026, 10, 28, 1, 0, 0),
      ),
    ).toBe(false);
    expect(m1.filter((c) => c.ts < Date.UTC(2026, 10, 28, 0, 0, 0))).toHaveLength(10);
    await hub.stop("XAUUSD");
  });
});

describe("HOTFIX #2 — preload lich su theo tung lan start (ADR-0032)", () => {
  /** Nen M1 gia lap: open thay doi moi phut de bo loc weekend-filler khong loai nen nao. */
  function syntheticCandles(firstTs: number, count: number): Candle[] {
    const out: Candle[] = [];
    for (let i = 0; i < count; i++) {
      const o = 2600 + i * 0.01;
      out.push({
        ts: firstTs + i * MIN,
        o,
        h: o + 0.05,
        l: o - 0.05,
        c: o + 0.02,
        v: 10,
        closed: true,
      });
    }
    return out;
  }

  it("live: preload mac dinh 5000 nen M1 + M9 co nen cu (FR-02)", async () => {
    const { hub } = makeHub();
    const provider = new FakeProvider();
    provider.serverTimeValue = MONDAY; // thu Hai 30/11/2026 12:00 UTC
    // Nen dau lech +30s so voi moc from (hub lay now sau khi sync clock
    // nen from lech vai ms — tranh truong hop nen dung moc bien bi loc mat).
    provider.historyData = syntheticCandles(MONDAY - 5000 * MIN + 30_000, 5000);
    await hub.start("XAUUSD", provider);
    // V11-1b: start() goi them history H1/H4/D1 (3 call) — chi dem goi M1.
    expect(provider.historyCalls.filter((c) => c.tf === "1m")).toHaveLength(1);
    expect(provider.historyCalls[0]?.from).toBeLessThanOrEqual(MONDAY - 5000 * MIN + 30_000);
    expect(provider.historyCalls[0]?.to).toBeGreaterThanOrEqual(MONDAY - MIN);
    const m1 = hub.candles("XAUUSD", 1);
    expect(m1).toHaveLength(5000);
    expect(m1[0]?.ts).toBe(MONDAY - 5000 * MIN + 30_000);
    const m9 = hub.candles("XAUUSD", 9);
    expect(m9).toHaveLength(556);
    expect(m9[0]?.ts).toBe(Date.UTC(2026, 10, 27, 0, 36, 0));
    expect(m9[555]?.ts).toBe(Date.UTC(2026, 10, 30, 11, 51, 0));
    expect(hub.getSourceState("XAUUSD").historyFailed).toBe(false);
    await hub.stop("XAUUSD");
  });

  it("per-start preload=false thang constructor mac dinh true (demo replay)", async () => {
    const { hub } = makeHub();
    const provider = new FakeProvider();
    provider.serverTimeValue = MONDAY;
    provider.historyData = syntheticCandles(MONDAY - 120 * MIN + 30_000, 120);
    await hub.start("XAUUSD", provider, { preloadHistory: false });
    expect(provider.historyCalls).toHaveLength(0);
    expect(hub.candles("XAUUSD", 1)).toHaveLength(0);
    expect(hub.getSourceState("XAUUSD").historyFailed).toBe(false);
    await hub.stop("XAUUSD");
  });

  it("per-start preload=true thang constructor false (live) — 120 nen + M9 co nen cu", async () => {
    const { hub } = makeHub({ preloadHistory: false, historyCount: 120 });
    const provider = new FakeProvider();
    provider.serverTimeValue = Date.UTC(2026, 10, 30, 10, 0, 0);
    provider.historyData = syntheticCandles(Date.UTC(2026, 10, 30, 8, 0, 30), 120);
    await hub.start("XAUUSD", provider, { preloadHistory: true });
    expect(provider.historyCalls.filter((c) => c.tf === "1m")).toHaveLength(1);
    const m1 = hub.candles("XAUUSD", 1);
    expect(m1).toHaveLength(120);
    const m9 = hub.candles("XAUUSD", 9);
    expect(m9).toHaveLength(14);
    expect(m9[0]?.ts).toBe(Date.UTC(2026, 10, 30, 7, 57, 0));
    expect(hub.getSourceState("XAUUSD").historyFailed).toBe(false);
    await hub.stop("XAUUSD");
  });

  it("history loi: start van thanh cong, m1 rong, historyFailed=true (khong throw, khong im lang)", async () => {
    const { hub } = makeHub();
    const provider = new FakeProvider();
    provider.serverTimeValue = MONDAY;
    provider.historyThrows = true;
    await hub.start("XAUUSD", provider);
    // V11-1b: M1 loi 1 call; HTF loi them 3 call (khong throw, htfFailed).
    expect(provider.historyCalls.filter((c) => c.tf === "1m")).toHaveLength(1);
    expect(hub.candles("XAUUSD", 1)).toHaveLength(0);
    expect(hub.getSourceState("XAUUSD").historyFailed).toBe(true);
    // Tick live sau do van tich nen binh thuong.
    provider.emitTick({ symbol: "XAUUSD", ts: MONDAY, last: 3670, bid: 3670 });
    expect(hub.candles("XAUUSD", 1)).toHaveLength(1);
    await hub.stop("XAUUSD");
  });

  it("start lai sau loi: preload thanh cong thi historyFailed tro ve false", async () => {
    const { hub } = makeHub();
    const provider = new FakeProvider();
    provider.serverTimeValue = MONDAY;
    provider.historyThrows = true;
    await hub.start("XAUUSD", provider);
    expect(hub.getSourceState("XAUUSD").historyFailed).toBe(true);
    provider.historyThrows = false;
    provider.historyData = syntheticCandles(MONDAY - 10 * MIN + 30_000, 10);
    await hub.start("XAUUSD", provider);
    expect(hub.candles("XAUUSD", 1)).toHaveLength(10);
    expect(hub.getSourceState("XAUUSD").historyFailed).toBe(false);
    await hub.stop("XAUUSD");
  });
});

describe("V11-1 — Data Quality Gate + stale detection (D-9, TC-16/TC-23/TC-26)", () => {
  type HubOpts = ConstructorParameters<typeof MarketDataHub>[2];

  function makeV11Hub(opts?: HubOpts) {
    const bus = new EventBus();
    const clock = new ServerClock();
    const hub = new MarketDataHub(bus, clock, { preloadHistory: false, ...opts });
    return { bus, clock, hub };
  }

  const tick = (ts: number, price = 3669, extra?: Partial<Tick>): Tick => ({
    symbol: "XAUUSD",
    ts,
    bid: price,
    ask: price + 0.5,
    last: price,
    volume: 10,
    ...extra,
  });

  it("nguong stale mac dinh 10s: tuoi o 5s, stale o 11s, provider 'down' (hieu luc) o 21s + alertsPaused + den do", async () => {
    const { hub } = makeV11Hub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    expect(hub.staleThresholdMs("XAUUSD")).toBe(DEFAULT_STALE_THRESHOLD_MS);

    provider.emitTick(tick(MONDAY, 3669));
    expect(hub.getSourceState("XAUUSD", MONDAY + 5_000).stale).toBe(false);
    expect(hub.getSourceState("XAUUSD", MONDAY + 5_000).dataAgeMs).toBe(5_000);
    expect(hub.isDataReliable("XAUUSD", MONDAY, MONDAY + 5_000)).toBe(true);

    const s11 = hub.getSourceState("XAUUSD", MONDAY + 11_000);
    expect(s11.stale).toBe(true);
    expect(s11.dataAgeMs).toBe(11_000);
    // Stale thi van "connected" o muc provider, nhung du lieu khong dang tin.
    expect(s11.providerStatus).toBe("connected");
    expect(hub.isDataReliable("XAUUSD", MONDAY, MONDAY + 11_000)).toBe(false);
    expect(hub.dataQuality("XAUUSD", MONDAY, MONDAY + 11_000)?.stale).toBe(true);

    const s21 = hub.getSourceState("XAUUSD", MONDAY + 21_000);
    expect(s21.providerStatus).toBe("down");
    expect(s21.light).toBe("red");
    expect(hub.alertsPaused("XAUUSD", MONDAY + 21_000)).toBe(true);
    expect(hub.isDataReliable("XAUUSD", MONDAY, MONDAY + 21_000)).toBe(false);
    await hub.stop("XAUUSD");
  });

  it("tick moi ve -> het stale, den + providerStatus tro lai binh thuong (recovery)", async () => {
    // Co dinh dong ho vao thu Hai (thi truong mo) bang fake timers:
    // ban cu dung Date.now() that nen fail xac dinh khi chay cuoi tuan
    // (vang dong cua -> khong stale -> providerStatus khong "down").
    // Fake timers cung giu latency ~ 0 cho tick hoi phuc (den xanh).
    vi.useFakeTimers();
    try {
      vi.setSystemTime(MONDAY);
      const { hub } = makeV11Hub();
      const provider = new FakeProvider();
      await hub.start("XAUUSD", provider);
      provider.emitStatus("connected");
      provider.emitTick(tick(MONDAY, 3669));
      expect(hub.getSourceState("XAUUSD", MONDAY + 21_000).providerStatus).toBe("down");
      const nowMs = MONDAY + 25_000;
      vi.setSystemTime(nowMs);
      provider.emitTick(tick(nowMs, 3670));
      const s = hub.getSourceState("XAUUSD", nowMs);
      expect(s.stale).toBe(false);
      expect(s.providerStatus).toBe("connected");
      expect(s.light).toBe("green");
      expect(hub.alertsPaused("XAUUSD", nowMs)).toBe(false);
      expect(hub.isDataReliable("XAUUSD", nowMs - (nowMs % MIN), nowMs)).toBe(true);
      await hub.stop("XAUUSD");
    } finally {
      vi.useRealTimers();
    }
  });

  it("thi truong dong (thu 7) -> khong danh stale du khong co tick ca phut", async () => {
    const { hub } = makeV11Hub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    const saturday = Date.UTC(2026, 10, 28, 12, 0, 0); // thu 7, vang dong cua
    expect(goldMarketStatus("XAUUSD", saturday)).toBe("closed");
    provider.emitTick(tick(saturday, 3669));
    expect(hub.getSourceState("XAUUSD", saturday + 120_000).stale).toBe(false);
    expect(hub.isDataReliable("XAUUSD", saturday, saturday + 120_000)).toBe(true);
    await hub.stop("XAUUSD");
  });

  it("staleThresholdMs cau hinh ghi de: 60s thi 11s chua stale", async () => {
    const { hub } = makeV11Hub({ staleThresholdMs: 60_000 });
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    provider.emitTick(tick(MONDAY, 3669));
    expect(hub.staleThresholdMs("XAUUSD")).toBe(60_000);
    expect(hub.getSourceState("XAUUSD", MONDAY + 11_000).stale).toBe(false);
    expect(hub.getSourceState("XAUUSD", MONDAY + 61_000).stale).toBe(true);
    await hub.stop("XAUUSD");
  });

  it("nguong dong tu khoang tick trung vi: tick cach 5s -> nguong 15s", async () => {
    const { hub } = makeV11Hub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    for (const t of staleFeedTicks(MONDAY, 4, 5_000, 3669)) provider.emitTick(t);
    // Trung vi 5s -> max(3*5s, 10s) = 15s.
    expect(hub.staleThresholdMs("XAUUSD")).toBe(15_000);
    expect(hub.getSourceState("XAUUSD", MONDAY + 15_000 + 10_000).stale).toBe(false);
    expect(hub.getSourceState("XAUUSD", MONDAY + 15_000 + 15_001).stale).toBe(true);
    await hub.stop("XAUUSD");
  });

  it("TC-26: nen tick volume = 0 -> volumeUnusable=true; volume > 0 hoac exchange thi dung duoc", async () => {
    const { hub } = makeV11Hub({ preloadHistory: true });
    const provider = new FakeProvider();
    provider.volumeKind = "tick";
    provider.historyData = zeroVolumeCandles(MONDAY - 2 * MIN, 2);
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    // Nen lich su volume 0 (tick) -> volumeUnusable.
    expect(hub.dataQuality("XAUUSD", MONDAY - 2 * MIN, MONDAY)?.volumeUnusable).toBe(true);
    expect(hub.dataQuality("XAUUSD", MONDAY - MIN, MONDAY)?.volumeUnusable).toBe(true);
    // Tick live co volume -> dung duoc.
    provider.emitTick(tick(MONDAY, 3669));
    expect(hub.dataQuality("XAUUSD", MONDAY, MONDAY)?.volumeUnusable).toBe(false);
    await hub.stop("XAUUSD");
  });

  it("spread/bid/ask/mid: co bid/ask thi tinh spread; tick khong co thi null (vang = null)", async () => {
    const { hub } = makeV11Hub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    provider.emitTick(tick(MONDAY, 3669));
    const s1 = hub.getSourceState("XAUUSD", MONDAY);
    expect(s1.bid).toBe(3669);
    expect(s1.ask).toBe(3669.5);
    expect(s1.mid).toBeCloseTo(3669.25, 6);
    expect(s1.spread).toBeCloseTo(0.5, 6);

    const { hub: hub2 } = makeV11Hub();
    const provider2 = new FakeProvider();
    await hub2.start("XAUUSD", provider2);
    provider2.emitStatus("connected");
    provider2.emitTick({ symbol: "XAUUSD", ts: MONDAY, last: 3669, volume: 10 });
    const s2 = hub2.getSourceState("XAUUSD", MONDAY);
    expect(s2.bid).toBeNull();
    expect(s2.ask).toBeNull();
    expect(s2.mid).toBeNull();
    expect(s2.spread).toBeNull(); // KHONG suy spread tu OHLC.
    await hub.stop("XAUUSD");
    await hub2.stop("XAUUSD");
  });

  it("volumeKind: nen preload giu nhan provider; nen live + placeholder mang nhan provider", async () => {
    const { hub } = makeV11Hub({ preloadHistory: true });
    const provider = new FakeProvider();
    provider.volumeKind = "tick";
    // Ghim gio server ve MONDAY: start() dong bo clock theo serverTime()
    // roi preload cua so [now - 5000 phut, now]. Khong ghim, now = gio may
    // that thi 2 nen MONDAY roi ngoai cua so sau ~5000 phut (test het han).
    provider.serverTimeValue = MONDAY;
    provider.historyData = [
      { ts: MONDAY - 2 * MIN, o: 3668, h: 3668, l: 3668, c: 3668, v: 5, closed: true },
      { ts: MONDAY - MIN, o: 3668, h: 3669, l: 3668, c: 3669, v: 7, closed: true },
    ];
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    const pre = hub.candles("XAUUSD", 1);
    expect(pre).toHaveLength(2);
    expect(pre[0]?.volumeKind).toBe("tick");
    expect(pre[1]?.volumeKind).toBe("tick");

    provider.emitTick(tick(MONDAY, 3669));
    const live = hub.candles("XAUUSD", 1).find((c) => c.ts === MONDAY);
    expect(live?.volumeKind).toBe("tick");
    // Tick nhay 2 phut -> placeholder missing mang nhan provider.
    provider.emitTick(tick(MONDAY + 3 * MIN, 3670));
    const ph = hub.candles("XAUUSD", 1).find((c) => c.ts === MONDAY + 2 * MIN);
    expect(ph?.missing).toBe(true);
    expect(ph?.volumeKind).toBe("tick");
    await hub.stop("XAUUSD");
  });

  it("volumeKind mac dinh 'unknown' khi provider khong khai bao", async () => {
    const { hub } = makeV11Hub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    provider.emitTick(tick(MONDAY, 3669));
    const live = hub.candles("XAUUSD", 1).find((c) => c.ts === MONDAY);
    expect(live?.volumeKind).toBe("unknown");
    await hub.stop("XAUUSD");
  });

  it("credit (L3): start() ghi quote 1 + M1 1 + HTF 3 + ws 1 = 6; canh bao 800 + dung poll silver", async () => {
    const { bus, hub } = makeV11Hub({ preloadHistory: true });
    const warnings: { used: number; remaining: number; cap: number }[] = [];
    const exceeded: { used: number; cap: number }[] = [];
    bus.on("credit:warning", (p) => warnings.push(p));
    bus.on("credit:exceeded", (p) => exceeded.push(p));
    const provider = new FakeTwelveProvider();
    await hub.start("XAUUSD", provider);
    // start(): serverTime sync (quote 1) + preload M1 (1) + tai HTF H1/H4/D1 (3) + WS subscribe (1).
    // V11-1b: cold start 6 credits/symbol (khop phu luc thiet ke §9).
    const usage = hub.creditUsage();
    expect(usage.used).toBe(6);
    expect(usage.cap).toBe(800);
    expect(usage.remaining).toBe(794);
    expect(usage.nearCap).toBe(false);
    expect(usage.exceeded).toBe(false);
    expect(usage.silverPollingStopped).toBe(false);
    expect(hub.silverPollingAllowed()).toBe(true);

    // Gan cap: +694 = 700 (con 100 <= 100) -> warning 1 lan, chua vuot.
    // Warning ban o lan goi vuot nguong dau tien: used 700 (con 100).
    for (let i = 0; i < 694; i++) hub.recordCreditUse("twelvedata", "history", "XAGUSD");
    expect(hub.creditUsage().used).toBe(700);
    expect(hub.creditUsage().nearCap).toBe(true);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.remaining).toBe(100);
    expect(warnings[0]?.used).toBe(700);
    expect(hub.silverPollingAllowed()).toBe(true);
    // Vuot cap: +100 = 800 -> exceeded 1 lan, dung poll silver.
    for (let i = 0; i < 100; i++) hub.recordCreditUse("twelvedata", "history", "XAGUSD");
    expect(hub.creditUsage().used).toBe(800);
    expect(hub.creditUsage().exceeded).toBe(true);
    expect(exceeded).toHaveLength(1);
    expect(exceeded[0]?.used).toBeGreaterThanOrEqual(800);
    expect(hub.silverPollingAllowed()).toBe(false);
    expect(hub.creditUsage().silverPollingStopped).toBe(true);
    await hub.stop("XAUUSD");
  });

  it("credit: provider khac Twelve Data khong tinh credit", async () => {
    const { hub } = makeV11Hub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    expect(hub.creditUsage().used).toBe(0);
    expect(hub.silverPollingAllowed()).toBe(true);
    await hub.stop("XAUUSD");
  });

  it("silver polling: chu ky 180s, 60s bi cam (vuot cap 800/ngay)", () => {
    expect(SILVER_POLL_INTERVAL_MS).toBe(180_000);
    expect(SILVER_POLL_INTERVAL_FORBIDDEN_MS).toBe(60_000);
    const { hub } = makeV11Hub();
    expect(hub.silverPollDue(null)).toBe(true); // chua poll bao gio
    expect(hub.silverPollDue(MONDAY, MONDAY + 60_000)).toBe(false);
    expect(hub.silverPollDue(MONDAY, MONDAY + 179_999)).toBe(false);
    expect(hub.silverPollDue(MONDAY, MONDAY + 180_000)).toBe(true);
  });

  it("contract spec: moi -> dung duoc; het han (7 ngay) -> null", async () => {
    const { hub } = makeV11Hub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    const spec: ContractSpec = {
      symbol: "XAUUSD",
      brokerSymbol: "GOLD",
      tickSize: 0.01,
      tickValue: 1,
      contractSize: 100,
      volumeMin: 0.01,
      volumeMax: 100,
      volumeStep: 0.01,
      quoteCurrency: "USD",
      accountCurrency: "USD",
      source: "manual",
      verifiedByUser: true,
      fetchedAt: MONDAY,
    };
    hub.setContractSpec(spec);
    expect(hub.contractSpec("XAUUSD")).toBe(spec);
    expect(hub.usableContractSpec("XAUUSD", MONDAY + 60_000)).toBe(spec);
    expect(hub.usableContractSpec("XAUUSD", MONDAY + 8 * 24 * 60 * 60 * 1000)).toBeNull();
    expect(hub.usableContractSpec("BTCUSDT", MONDAY)).toBeNull();
    await hub.stop("XAUUSD");
  });

  it("snapshot fingerprint (TC-23): id xac dinh, spread + quality_flags giai ma duoc", async () => {
    const { hub } = makeV11Hub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    provider.emitTick(tick(MONDAY, 3669));
    const row = hub.snapshotFingerprint("XAUUSD", 1, MONDAY);
    expect(row).not.toBeNull();
    expect(row?.id).toBe(`XAUUSD|M1|${MONDAY}`);
    expect(row?.provider).toBe("fake");
    expect(row?.timeframe).toBe("M1");
    expect(row?.last).toBe(3669);
    expect(row?.spread).toBeCloseTo(0.5, 6);
    const flags = JSON.parse(row?.qualityFlags ?? "{}") as {
      stale?: boolean;
      dataAgeMs?: number;
      dataSource?: string;
      candleCount?: number;
      fromTs?: number;
      toTs?: number;
    };
    expect(flags.stale).toBe(false);
    expect(flags.dataAgeMs).toBe(0);
    expect(flags.dataSource).toBe("fake");
    expect(flags.candleCount).toBe(1);
    expect(flags.fromTs).toBe(MONDAY);
    expect(flags.toTs).toBe(MONDAY);
    expect(hub.snapshotFingerprint("BTCUSDT", 1, MONDAY)).toBeNull();
    await hub.stop("XAUUSD");
  });

  it("isDataReliable: gap chua va (missing) -> false; symbol chua start -> false", async () => {
    const { hub } = makeV11Hub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    provider.emitTick(tick(MONDAY, 3669));
    provider.emitTick(tick(MONDAY + 3 * MIN, 3670)); // tao placeholder MONDAY+2m
    expect(hub.isDataReliable("XAUUSD", MONDAY + 2 * MIN, MONDAY + 3 * MIN)).toBe(false);
    expect(hub.isDataReliable("XAUUSD", MONDAY, MONDAY + 3 * MIN)).toBe(true);
    expect(hub.isDataReliable("CHUA-CO", MONDAY, MONDAY)).toBe(false);
    await hub.stop("XAUUSD");
  });
});

/** Fake provider tra lich su theo tung khung + ghi lai moi lan goi (V11-1b). */
class FakeHtfProvider implements IMarketDataProvider {
  readonly id = "fake-htf";
  volumeKind: VolumeKind = "tick";
  historyByTf: Partial<Record<HistoryTimeframe, Candle[]>> = {};
  throwsTf = new Set<HistoryTimeframe>();
  calls: Array<{ tf: HistoryTimeframe; from: number; to: number }> = [];
  serverTimeValue: number | null = null;
  private readonly observers = new Set<(s: ProviderStatus) => void>();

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
    for (const o of [...this.observers]) o(s);
  }

  async symbols(): Promise<string[]> {
    return ["XAUUSD"];
  }

  async connect(): Promise<void> {}

  subscribe(_symbols: string[], _onTick: (t: Tick) => void): () => void {
    return () => {};
  }

  async history(
    _symbol: string,
    tf: HistoryTimeframe,
    from: number,
    to: number,
  ): Promise<Candle[]> {
    this.calls.push({ tf, from, to });
    if (this.throwsTf.has(tf)) throw new Error(`fake history ${tf} loi`);
    return (this.historyByTf[tf] ?? [])
      .filter((c) => c.ts >= from && c.ts <= to)
      .map((c) => ({ ...c }));
  }

  async serverTime(): Promise<number> {
    return this.serverTimeValue ?? Date.now();
  }
}

/** Nen HTF: close tang 1/nen, bien do 10 (h = c+5, l = c-5) -> TR = 10, ATR14 = 10. */
function htfCandles(startTs: number, count: number, bucketMs: number, base = 4000): Candle[] {
  return Array.from({ length: count }, (_, i) => {
    const c = base + i;
    return { ts: startTs + i * bucketMs, o: c, h: c + 5, l: c - 5, c, v: 10, closed: true };
  });
}

function m1Candles(startTs: number, count: number, base = 4000): Candle[] {
  return Array.from({ length: count }, (_, i) => {
    const c = base + i;
    return { ts: startTs + i * MIN, o: c, h: c + 1, l: c - 1, c, v: 1, closed: true };
  });
}

/** EMA tinh doc lap trong test (core khong duoc import indicators). */
function emaInline(values: number[], period: number): number {
  const k = 2 / (period + 1);
  let e = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) {
    e = (values[i] ?? 0) * k + e * (1 - k);
  }
  return e;
}

describe("V11-1b — HTF + warm-start + TC-30 (D-27/D-26/D-29)", () => {
  const H1 = 3_600_000;
  // Thu Hai 30/11/2026 12:00 UTC — thi truong mo, tranh loc filler cuoi tuan (GĐ6).
  const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);

  function setup(provider: FakeHtfProvider) {
    provider.serverTimeValue = NOW;
    const { bus, hub } = makeHub();
    return { bus, hub };
  }

  it("warmupStatus tra null khi chua start; tai HTF noi tiep H1->H4->D1, moi khung 1 call", async () => {
    const provider = new FakeHtfProvider();
    const { hub } = setup(provider);
    expect(hub.warmupStatus("XAUUSD", "H1")).toBeNull();
    provider.historyByTf["1h"] = htfCandles(NOW - 10 * H1, 10, H1);
    provider.historyByTf["4h"] = htfCandles(NOW - 10 * 4 * H1, 10, 4 * H1);
    provider.historyByTf["1day"] = htfCandles(NOW - 10 * 24 * H1, 10, 24 * H1);
    await hub.start("XAUUSD", provider);
    const tfs = provider.calls.map((c) => c.tf);
    expect(tfs).toEqual(["1m", "1h", "4h", "1day"]);
    expect(hub.warmupStatus("XAUUSD", "H1")).toEqual({
      symbol: "XAUUSD",
      tf: "H1",
      closedCount: 10,
      required: 600,
      ready: false,
      failed: false,
      // D-WARM-03: tai xong 10 nen (< 600), khong loi -> short=true,
      // dang cho 1 lan tu thu lai sau 5 phut.
      short: true,
      shortRetryPending: true,
      lastError: null,
    });
    expect(hub.htfCandles("XAUUSD", "H1")).toHaveLength(10);
  });

  it("1 khung loi (H4) khong fail start: H4 failed=true, H1/D1 binh thuong", async () => {
    const provider = new FakeHtfProvider();
    provider.throwsTf.add("4h");
    provider.historyByTf["1h"] = htfCandles(NOW - 10 * H1, 10, H1);
    // M-01 (V11-4b): 10 nen D1 lien tuc luon vuot qua cuoi tuan (2 nen
    // roi vao cua so dong) nen dung 5 nen D1 ngay trong tuan Mon-Fri
    // (23-27/11) de test nay chi do viec 1 khung loi, khong do loc filler.
    provider.historyByTf["1day"] = htfCandles(Date.UTC(2026, 10, 23, 12, 0, 0), 5, 24 * H1);
    const { hub } = setup(provider);
    await expect(hub.start("XAUUSD", provider)).resolves.toBeUndefined();
    expect(hub.warmupStatus("XAUUSD", "H4")).toMatchObject({
      failed: true,
      ready: false,
      closedCount: 0,
    });
    expect(hub.warmupStatus("XAUUSD", "H1")).toMatchObject({ failed: false, closedCount: 10 });
    expect(hub.warmupStatus("XAUUSD", "D1")).toMatchObject({ failed: false, closedCount: 5 });
  });

  it("m1Count 6000 (D-26): goi history M1 voi from = now - 6000 phut", async () => {
    const provider = new FakeHtfProvider();
    const { hub } = setup(provider);
    await hub.start("XAUUSD", provider, { m1Count: 6000 });
    const m1Call = provider.calls.find((c) => c.tf === "1m");
    expect(m1Call).toBeDefined();
    expect(m1Call?.from).toBeGreaterThanOrEqual(NOW - 6000 * MIN - 10_000);
    expect(m1Call?.from).toBeLessThanOrEqual(NOW - 6000 * MIN + 10_000);
  });

  it("seed + va duoi: moi khung chi 1 call history tu lastTs+bucket; seed duoc giu", async () => {
    const provider = new FakeHtfProvider();
    const { hub } = setup(provider);
    const h1Seed = htfCandles(NOW - 602 * H1, 600, H1);
    const h4Seed = htfCandles(NOW - 602 * 4 * H1, 600, 4 * H1);
    const d1Seed = htfCandles(NOW - 602 * 24 * H1, 600, 24 * H1);
    const lastH1 = h1Seed[h1Seed.length - 1]?.ts ?? 0;
    provider.historyByTf["1h"] = [{ ...htfCandles(lastH1 + H1, 1, H1, 4600)[0]! }];
    provider.historyByTf["4h"] = [];
    provider.historyByTf["1day"] = [];
    await hub.start("XAUUSD", provider, {
      seededHtf: { H1: h1Seed, H4: h4Seed, D1: d1Seed },
    });
    const h1Calls = provider.calls.filter((c) => c.tf === "1h");
    expect(h1Calls).toHaveLength(1);
    expect(h1Calls[0]?.from).toBe(lastH1 + H1);
    expect(hub.htfCandles("XAUUSD", "H1")).toHaveLength(601);
    expect(hub.htfCandles("XAUUSD", "H1")[600]?.ts).toBe(lastH1 + H1);
    expect(provider.calls.filter((c) => c.tf === "4h")).toHaveLength(1);
    expect(provider.calls.filter((c) => c.tf === "1day")).toHaveLength(1);
  });

  it("seed M1 + va duoi: M1 chi 1 call; seed xau (NaN/unclosed/missing) bi loai", async () => {
    const provider = new FakeHtfProvider();
    const { hub } = setup(provider);
    const seed = m1Candles(NOW - 10 * MIN, 10, 4000);
    const badSeed: Candle[] = [
      ...seed,
      { ts: NOW, o: Number.NaN, h: 1, l: 1, c: 1, v: 1, closed: true },
      { ts: NOW + MIN, o: 1, h: 1, l: 1, c: 1, v: 1, closed: false },
      { ts: NOW + 2 * MIN, o: 1, h: 1, l: 1, c: 1, v: 1, closed: true, missing: true },
    ];
    provider.historyByTf["1m"] = m1Candles(NOW, 1, 4010);
    await hub.start("XAUUSD", provider, { seededM1: badSeed });
    expect(provider.calls.filter((c) => c.tf === "1m")).toHaveLength(1);
    const m1 = hub.candles("XAUUSD", 1);
    // 10 nen seed tot + 1 nen duoi; 3 nen xau bi loai.
    expect(m1).toHaveLength(11);
    expect(m1.every((c) => Number.isFinite(c.c) && c.closed === true)).toBe(true);
  });

  it("htfCandles chi tra nen dong; tra ban sao (sua khong anh huong Hub)", async () => {
    const provider = new FakeHtfProvider();
    const { hub } = setup(provider);
    const data = htfCandles(NOW - 3 * H1, 3, H1);
    provider.historyByTf["1h"] = [...data, { ...htfCandles(NOW, 1, H1, 4003)[0]!, closed: false }];
    await hub.start("XAUUSD", provider);
    const got = hub.htfCandles("XAUUSD", "H1");
    expect(got).toHaveLength(3);
    expect(got.every((c) => c.closed === true)).toBe(true);
    if (got[0]) got[0].c = 999999;
    expect(hub.htfCandles("XAUUSD", "H1")[0]?.c).not.toBe(999999);
  });

  it("TC-30: seed 600 nen H1 -> ready=true, EMA200 tinh duoc; 599 -> ready=false", async () => {
    const provider = new FakeHtfProvider();
    const { hub } = setup(provider);
    const seed600 = htfCandles(NOW - 600 * H1, 600, H1, 4000);
    provider.historyByTf["1h"] = [];
    await hub.start("XAUUSD", provider, { seededHtf: { H1: seed600 } });
    expect(hub.warmupStatus("XAUUSD", "H1")).toMatchObject({
      closedCount: 600,
      ready: true,
      failed: false,
    });
    const closes = hub.htfCandles("XAUUSD", "H1").map((c) => c.c);
    expect(closes).toHaveLength(600);
    const e200 = emaInline(closes, 200);
    expect(Number.isFinite(e200)).toBe(true);
    expect(e200).toBeGreaterThan(4000);
    // 599 nen -> chua ready.
    const provider2 = new FakeHtfProvider();
    provider2.serverTimeValue = NOW;
    const { hub: hub2 } = makeHub();
    await hub2.start("XAUUSD", provider2, {
      seededHtf: { H1: htfCandles(NOW - 599 * H1, 599, H1, 4000) },
    });
    expect(hub2.warmupStatus("XAUUSD", "H1")).toMatchObject({ closedCount: 599, ready: false });
    // Khung loi -> failed=true, ready=false.
    const provider3 = new FakeHtfProvider();
    provider3.serverTimeValue = NOW;
    provider3.throwsTf.add("1h");
    const { hub: hub3 } = makeHub();
    await hub3.start("XAUUSD", provider3);
    expect(hub3.warmupStatus("XAUUSD", "H1")).toMatchObject({ failed: true, ready: false });
  });

  describe("htf:divergence — lech gia dong > 0,1 x ATR14 (V11-1b §8)", () => {
    // Bucket H1 cuoi: 11:00-12:00. M1 trong bucket: 60 nen, close cuoi = base+59.
    // H1 provider: 20 nen, close cuoi (11:00) = 4019, ATR14 = 10 -> nguong 1.
    function divergenceSetup(m1Base: number, m1Count: number, h1LastClose: number) {
      const provider = new FakeHtfProvider();
      provider.historyByTf["1m"] = m1Candles(NOW - H1, m1Count, m1Base);
      // M-01 (V11-4b): 20 nen H1 lien tuc ket thuc thu Hai 11:00 luon
      // chua nen Chu nhat ban ngay (toan bo trong cua so dong) nen bi
      // loc -> ATR14 khong tinh duoc. Dung 22 nen ngay trong tuan:
      // thu Sau 27/11 12:00-21:00 (10 nen) + thu Hai 30/11 00:00-11:00
      // (12 nen), close lien tuc 3998..4019 -> ATR14 = 10 nhu cu.
      const fri = htfCandles(Date.UTC(2026, 10, 27, 12, 0, 0), 10, H1, 3998);
      const mon = htfCandles(Date.UTC(2026, 10, 30, 0, 0, 0), 12, H1, 4008);
      const h1 = [...fri, ...mon];
      const last = h1[h1.length - 1];
      if (last) last.c = h1LastClose;
      provider.historyByTf["1h"] = h1;
      return provider;
    }

    it("lech 5 (> 1) -> 1 event du truong", async () => {
      const provider = divergenceSetup(3955, 60, 4019);
      const { bus, hub } = setup(provider);
      const events: Array<Record<string, unknown>> = [];
      bus.on("htf:divergence", (p) => events.push(p as unknown as Record<string, unknown>));
      await hub.start("XAUUSD", provider);
      expect(events).toHaveLength(1);
      expect(events[0]).toEqual({
        symbol: "XAUUSD",
        tf: "H1",
        ts: NOW - H1,
        providerClose: 4019,
        aggregatedClose: 4014,
        atr14: 10,
      });
    });

    it("lech dung = nguong (1) -> khong event (dieu kien > , khong >=)", async () => {
      const provider = divergenceSetup(3959, 60, 4019);
      const { bus, hub } = setup(provider);
      const events: unknown[] = [];
      bus.on("htf:divergence", (p) => events.push(p));
      await hub.start("XAUUSD", provider);
      expect(events).toHaveLength(0);
    });

    it("M1 thieu trong bucket (30/60) -> khong event du lech lon", async () => {
      const provider = divergenceSetup(3955, 30, 4019);
      const { bus, hub } = setup(provider);
      const events: unknown[] = [];
      bus.on("htf:divergence", (p) => events.push(p));
      await hub.start("XAUUSD", provider);
      expect(events).toHaveLength(0);
    });
  });

  describe("va gap tu seed khi reconnect (V11-1b §4.2)", () => {
    it("lo M1 trong seed duoc fetch + chen khi reconnect", async () => {
      const provider = new FakeHtfProvider();
      const { hub } = setup(provider);
      // Seed M1 10 phut, thieu phut thu 5 (NOW-5*MIN).
      const seed = m1Candles(NOW - 10 * MIN, 10, 4000).filter((_, i) => i !== 5);
      const holeTs = NOW - 5 * MIN;
      provider.historyByTf["1m"] = [
        { ts: holeTs, o: 4005, h: 4006, l: 4004, c: 4005, v: 1, closed: true },
      ];
      await hub.start("XAUUSD", provider, { seededM1: seed });
      expect(hub.candles("XAUUSD", 1)).toHaveLength(9);
      provider.calls.length = 0;
      provider.emitStatus("connected");
      await sleep(50);
      const gapCall = provider.calls.find((c) => c.tf === "1m" && c.from === holeTs);
      expect(gapCall).toBeDefined();
      expect(gapCall?.to).toBe(holeTs);
      expect(hub.candles("XAUUSD", 1)).toHaveLength(10);
      expect(hub.candles("XAUUSD", 1).find((c) => c.ts === holeTs)?.gapFilled).toBe(true);
    });

    it("lo H1 trong seed duoc va bang history('1h') dung khung (khong gop M1)", async () => {
      const provider = new FakeHtfProvider();
      const { hub } = setup(provider);
      const seed = htfCandles(NOW - 10 * H1, 10, H1).filter((_, i) => i !== 5);
      const holeTs = NOW - 5 * H1;
      provider.historyByTf["1h"] = [
        { ts: holeTs, o: 4005, h: 4010, l: 4000, c: 4005, v: 10, closed: true },
      ];
      await hub.start("XAUUSD", provider, { seededHtf: { H1: seed } });
      expect(hub.htfCandles("XAUUSD", "H1")).toHaveLength(9);
      provider.calls.length = 0;
      provider.emitStatus("connected");
      await sleep(50);
      const gapCall = provider.calls.find((c) => c.tf === "1h" && c.from === holeTs);
      expect(gapCall).toBeDefined();
      expect(hub.htfCandles("XAUUSD", "H1")).toHaveLength(10);
      expect(hub.htfCandles("XAUUSD", "H1").find((c) => c.ts === holeTs)?.c).toBe(4005);
    });

    it("hotfix WS: lo H1 va loi -> goi lai ngay khong goi history('1h'); sau 60s goi lai", async () => {
      const provider = new FakeHtfProvider();
      const { hub } = setup(provider);
      const seed = htfCandles(NOW - 10 * H1, 10, H1).filter((_, i) => i !== 5);
      const holeTs = NOW - 5 * H1;
      provider.historyByTf["1h"] = [
        { ts: holeTs, o: 4005, h: 4010, l: 4000, c: 4005, v: 10, closed: true },
      ];
      provider.throwsTf.add("1h");
      await hub.start("XAUUSD", provider, { seededHtf: { H1: seed } });
      expect(hub.htfCandles("XAUUSD", "H1")).toHaveLength(9);
      provider.calls.length = 0;
      provider.emitStatus("connected");
      await sleep(50);
      // history('1h') duoc goi 1 lan va loi — lo van thieu.
      expect(provider.calls.filter((c) => c.tf === "1h")).toHaveLength(1);
      expect(hub.htfCandles("XAUUSD", "H1")).toHaveLength(9);
      // Dong Date.now de dieu khien cooldown (khong dung fake timer —
      // start/async can timer that).
      const nowSpy = vi.spyOn(Date, "now");
      try {
        let nowMs = Date.now();
        nowSpy.mockImplementation(() => nowMs);
        // Goi lai ngay (chua du 60s) -> khong goi history('1h').
        provider.emitStatus("down");
        provider.emitStatus("connected");
        await sleep(50);
        expect(provider.calls.filter((c) => c.tf === "1h")).toHaveLength(1);
        // Sau 60s: goi lai duoc, va thanh cong.
        nowMs += 61_000;
        provider.throwsTf.delete("1h");
        provider.emitStatus("down");
        provider.emitStatus("connected");
        await sleep(50);
        expect(provider.calls.filter((c) => c.tf === "1h")).toHaveLength(2);
        expect(hub.htfCandles("XAUUSD", "H1")).toHaveLength(10);
        expect(hub.htfCandles("XAUUSD", "H1").find((c) => c.ts === holeTs)?.c).toBe(4005);
      } finally {
        nowSpy.mockRestore();
      }
      await hub.stop("XAUUSD");
    });
  });
});

describe("Slice H1/D1 — retry khung HTF fail (§10, R3)", () => {
  const H1 = 3_600_000;
  // Thu Hai 30/11/2026 12:00 UTC — thi truong mo, tranh loc filler cuoi tuan (GĐ6).
  const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);

  function setup(provider: FakeHtfProvider) {
    provider.serverTimeValue = NOW;
    const { bus, hub } = makeHub();
    return { bus, hub };
  }

  /** Du lieu HTF hop le: H1 10 nen, H4 10 nen, D1 5 nen ngay trong tuan Mon-Fri (23-27/11). */
  function seedOk(provider: FakeHtfProvider) {
    provider.historyByTf["1h"] = htfCandles(NOW - 10 * H1, 10, H1);
    provider.historyByTf["4h"] = htfCandles(NOW - 10 * 4 * H1, 10, 4 * H1);
    provider.historyByTf["1day"] = htfCandles(Date.UTC(2026, 10, 23, 12, 0, 0), 5, 24 * H1);
  }

  const h1Calls = (provider: FakeHtfProvider) => provider.calls.filter((c) => c.tf === "1h").length;

  afterEach(() => {
    vi.useRealTimers();
  });

  it("fail 1 lan -> advance 60s -> retry thanh cong -> htfFailed rong + diagnostic ghi ly do", async () => {
    vi.useFakeTimers();
    const provider = new FakeHtfProvider();
    provider.throwsTf.add("1h");
    seedOk(provider);
    const { bus, hub } = setup(provider);
    const diagnostics: DiagnosticEventPayload[] = [];
    bus.on("diagnostic", (p) => diagnostics.push(p));
    try {
      await hub.start("XAUUSD", provider);
      expect(hub.warmupStatus("XAUUSD", "H1")).toMatchObject({ failed: true, closedCount: 0 });
      const lastError = hub.warmupStatus("XAUUSD", "H1")?.lastError;
      expect(lastError).toContain("fake history 1h loi");
      // D-WARM-03: H4/D1 tai xong chi 10/5 nen (< 600) nen ghi them
      // 2 diagnostic "htf-load-short" — dem rieng theo kind.
      const failures = diagnostics.filter((d) => d.kind === "htf-load-failed");
      expect(failures).toHaveLength(1);
      expect(failures[0]).toEqual({
        kind: "htf-load-failed",
        symbol: "XAUUSD",
        detail: { tf: "H1", error: lastError },
      });
      // Het loi truoc 60s; retry tu dong chua chay.
      provider.throwsTf.delete("1h");
      await vi.advanceTimersByTimeAsync(59_000);
      expect(h1Calls(provider)).toBe(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(h1Calls(provider)).toBe(2);
      expect(hub.warmupStatus("XAUUSD", "H1")).toMatchObject({
        failed: false,
        closedCount: 10,
        lastError: null,
      });
    } finally {
      await hub.stop("XAUUSD");
    }
  });

  it("retry that bai 2 lan -> khong con lan tu dong; retry thu cong van chay vuot ngan sach", async () => {
    vi.useFakeTimers();
    const provider = new FakeHtfProvider();
    provider.throwsTf.add("1h");
    seedOk(provider);
    const { hub } = setup(provider);
    try {
      await hub.start("XAUUSD", provider);
      expect(h1Calls(provider)).toBe(1);
      await vi.advanceTimersByTimeAsync(60_000); // lan 1 (60s tu luc fail)
      expect(h1Calls(provider)).toBe(2);
      await vi.advanceTimersByTimeAsync(120_000); // lan 2 (180s tu luc fail)
      expect(h1Calls(provider)).toBe(3);
      await vi.advanceTimersByTimeAsync(3_600_000); // xa hon — khong con timer tu dong
      expect(h1Calls(provider)).toBe(3);
      // Thu cong (T3) vuot ngan sach tu dong.
      await hub.retryFailedHtf("XAUUSD");
      expect(h1Calls(provider)).toBe(4);
      expect(hub.warmupStatus("XAUUSD", "H1")).toMatchObject({ failed: true });
    } finally {
      await hub.stop("XAUUSD");
    }
  });

  it("O-F10: retry thu cong that bai -> lastError cap nhat ly do moi", async () => {
    vi.useFakeTimers();
    const provider = new FakeHtfProvider();
    provider.throwsTf.add("1h");
    seedOk(provider);
    const { hub } = setup(provider);
    try {
      await hub.start("XAUUSD", provider);
      const firstError = hub.warmupStatus("XAUUSD", "H1")?.lastError;
      expect(firstError).toContain("fake history 1h loi");
      // Retry thu cong gap loi KHAC (0 nen tra ve).
      provider.throwsTf.delete("1h");
      provider.historyByTf["1h"] = [];
      await hub.retryFailedHtf("XAUUSD");
      expect(hub.warmupStatus("XAUUSD", "H1")).toMatchObject({
        failed: true,
        lastError: "không có nến nào trả về",
      });
      expect(hub.warmupStatus("XAUUSD", "H1")?.lastError).not.toBe(firstError);
    } finally {
      await hub.stop("XAUUSD");
    }
  });

  it("reconnect -> retry som, tieu 1 luot ngan sach (lan timer 60s khong chay lai)", async () => {
    vi.useFakeTimers();
    const provider = new FakeHtfProvider();
    provider.throwsTf.add("1h");
    seedOk(provider);
    const { hub } = setup(provider);
    try {
      await hub.start("XAUUSD", provider);
      expect(h1Calls(provider)).toBe(1);
      // Reconnect that bai (van loi) — T2 chay ngay, tieu lan 1.
      provider.emitStatus("reconnecting");
      await vi.advanceTimersByTimeAsync(0);
      provider.emitStatus("connected");
      await vi.advanceTimersByTimeAsync(0);
      expect(h1Calls(provider)).toBe(2);
      // Lan 1 da bi T2 tieu: den 60s tu luc fail khong co retry nao nua.
      await vi.advanceTimersByTimeAsync(60_000);
      expect(h1Calls(provider)).toBe(2);
      // Lan 2 chay o 180s tu luc fail.
      await vi.advanceTimersByTimeAsync(120_000);
      expect(h1Calls(provider)).toBe(3);
    } finally {
      await hub.stop("XAUUSD");
    }
  });

  it("2 lan retry thu cong dong thoi chi tao 1 call history (chong chay trung)", async () => {
    vi.useFakeTimers();
    const provider = new FakeHtfProvider();
    provider.throwsTf.add("1h");
    seedOk(provider);
    const { hub } = setup(provider);
    try {
      await hub.start("XAUUSD", provider);
      expect(h1Calls(provider)).toBe(1);
      provider.throwsTf.delete("1h");
      await Promise.all([hub.retryFailedHtf("XAUUSD"), hub.retryFailedHtf("XAUUSD")]);
      expect(h1Calls(provider)).toBe(2);
      expect(hub.warmupStatus("XAUUSD", "H1")).toMatchObject({ failed: false, closedCount: 10 });
    } finally {
      await hub.stop("XAUUSD");
    }
  });

  it("load tra 0 nen dong -> fail 'khong co nen nao tra ve' -> T1 60s retry thanh cong", async () => {
    vi.useFakeTimers();
    const provider = new FakeHtfProvider();
    provider.historyByTf["1h"] = []; // 0 nen
    provider.historyByTf["4h"] = htfCandles(NOW - 10 * 4 * H1, 10, 4 * H1);
    provider.historyByTf["1day"] = htfCandles(Date.UTC(2026, 10, 23, 12, 0, 0), 5, 24 * H1);
    const { hub } = setup(provider);
    try {
      await hub.start("XAUUSD", provider);
      expect(hub.warmupStatus("XAUUSD", "H1")).toMatchObject({
        failed: true,
        lastError: "không có nến nào trả về",
      });
      provider.historyByTf["1h"] = htfCandles(NOW - 10 * H1, 10, H1);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(hub.warmupStatus("XAUUSD", "H1")).toMatchObject({ failed: false, closedCount: 10 });
    } finally {
      await hub.stop("XAUUSD");
    }
  });

  it("O-F2: symbol ngoai 4 GoldPulse tra 0 nen -> KHONG fail (quy tac §10.2 chi ap 4 symbol)", async () => {
    vi.useFakeTimers();
    const provider = new FakeHtfProvider();
    // Khong seed lich su: ca 3 khung tra [].
    const { bus, hub } = setup(provider);
    const diagnostics: DiagnosticEventPayload[] = [];
    bus.on("diagnostic", (p) => diagnostics.push(p));
    try {
      await hub.start("EURUSD", provider);
      for (const tf of ["H1", "H4", "D1"] as const) {
        expect(hub.warmupStatus("EURUSD", tf)).toMatchObject({
          failed: false,
          closedCount: 0,
          lastError: null,
        });
      }
      expect(diagnostics.filter((d) => d.kind === "htf-load-failed")).toHaveLength(0);
    } finally {
      await hub.stop("EURUSD");
    }
  });

  it("start() lai reset ngan sach: khung fail duoc retry tu dong lai", async () => {
    vi.useFakeTimers();
    const provider = new FakeHtfProvider();
    provider.throwsTf.add("1h");
    seedOk(provider);
    const { hub } = setup(provider);
    try {
      await hub.start("XAUUSD", provider);
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(h1Calls(provider)).toBe(3);
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(h1Calls(provider)).toBe(3);
      // start() lai (van loi) -> ngan sach reset, T1 chay lai sau 60s.
      await hub.start("XAUUSD", provider);
      expect(h1Calls(provider)).toBe(4);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(h1Calls(provider)).toBe(5);
    } finally {
      await hub.stop("XAUUSD");
    }
  });
});

describe("D-WARM — short HTF + retry M1 (Founder duyet 10:35, thiet ke R3)", () => {
  const H1 = 3_600_000;
  // Thu Hai 30/11/2026 12:00 UTC — thi truong mo, tranh loc filler cuoi tuan (GĐ6).
  const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);

  function setup(provider: FakeHtfProvider) {
    provider.serverTimeValue = NOW;
    const { bus, hub } = makeHub();
    return { bus, hub };
  }

  const callsFor = (provider: FakeHtfProvider, tf: HistoryTimeframe) =>
    provider.calls.filter((c) => c.tf === tf);

  afterEach(() => {
    vi.useRealTimers();
  });

  it("TC-30a: seed 1000 bucket H1 (da loc cuoi tuan nhu store) -> closed >= 600, ready=true", async () => {
    const provider = new FakeHtfProvider();
    const { hub } = setup(provider);
    // Store chi luu nen da loc o lan tai truoc — mo phong dung noi
    // dung store sau 1 lan tai 1000 bucket: 1000 nen lien tuc tru
    // filler cuoi tuan (M-01).
    const window1000 = htfCandles(NOW - 1000 * H1, 1000, H1);
    const seed = window1000.filter((c) => !isWeekendFillerCandle("XAUUSD", c.ts, H1));
    expect(seed.length).toBeGreaterThanOrEqual(600);
    provider.historyByTf["1h"] = [];
    provider.historyByTf["4h"] = [];
    provider.historyByTf["1day"] = [];
    await hub.start("XAUUSD", provider, { seededHtf: { H1: seed } });
    const w = hub.warmupStatus("XAUUSD", "H1");
    expect(w).toMatchObject({ ready: true, failed: false, short: false });
    expect(w?.closedCount).toBeGreaterThanOrEqual(600);
    await hub.stop("XAUUSD");
  });

  it("TC-30b: seed 599 nen giao dich -> ready=false, short=true (giu bien 599/600)", async () => {
    const provider = new FakeHtfProvider();
    const { hub } = setup(provider);
    const seed599 = htfCandles(NOW - 599 * H1, 599, H1);
    await hub.start("XAUUSD", provider, { seededHtf: { H1: seed599 } });
    expect(hub.warmupStatus("XAUUSD", "H1")).toMatchObject({
      closedCount: 599,
      ready: false,
      failed: false,
      short: true,
    });
    await hub.stop("XAUUSD");
  });

  it("TC-30c: tai truc tiep cua so 1000 bucket -> du >= 600 nen (khong con tai hien 438), moi khung 1 call", async () => {
    const provider = new FakeHtfProvider();
    const { hub } = setup(provider);
    provider.historyByTf["1h"] = htfCandles(NOW - 1000 * H1, 1000, H1);
    provider.historyByTf["4h"] = htfCandles(NOW - 1000 * 4 * H1, 1000, 4 * H1);
    provider.historyByTf["1day"] = htfCandles(NOW - 1000 * 24 * H1, 1000, 24 * H1);
    await hub.start("XAUUSD", provider);
    // Cua so tai dung 1000 bucket/khung (D-WARM-01).
    const bucketMsFor: Record<"1h" | "4h" | "1day", number> = {
      "1h": H1,
      "4h": 4 * H1,
      "1day": 24 * H1,
    };
    for (const tf of ["1h", "4h", "1day"] as const) {
      const call = callsFor(provider, tf)[0];
      expect(call).toBeDefined();
      expect(call!.to - call!.from).toBe(1000 * bucketMsFor[tf]);
    }
    // Moi khung 1 call (WARM-6: cold start khong ton them credit).
    expect(provider.calls.map((c) => c.tf)).toEqual(["1m", "1h", "4h", "1day"]);
    for (const tf of ["H1", "H4", "D1"] as const) {
      const w = hub.warmupStatus("XAUUSD", tf);
      expect(w?.closedCount).toBeGreaterThanOrEqual(600);
      expect(w).toMatchObject({ ready: true, failed: false, short: false });
    }
    await hub.stop("XAUUSD");
  });

  it("WARM-1: tai xong short (500 nen -> < 600, khong loi) -> diagnostic htf-load-short + 1 lan tu thu lai sau 5 phut voi cua so 1500", async () => {
    vi.useFakeTimers();
    const provider = new FakeHtfProvider();
    // 500 nen H1 lien tuc (09/11 -> 30/11): loc cuoi tuan con ~368 — mo
    // phong provider tra thieu nhu cua so cu (438/600).
    provider.historyByTf["1h"] = htfCandles(NOW - 500 * H1, 500, H1);
    provider.historyByTf["4h"] = [];
    provider.historyByTf["1day"] = [];
    const { bus, hub } = setup(provider);
    const diagnostics: DiagnosticEventPayload[] = [];
    bus.on("diagnostic", (p) => diagnostics.push(p));
    try {
      await hub.start("XAUUSD", provider);
      const w = hub.warmupStatus("XAUUSD", "H1");
      expect(w?.closedCount).toBeGreaterThan(0);
      expect(w?.closedCount).toBeLessThan(600);
      expect(w).toMatchObject({ ready: false, failed: false, short: true });
      const shorts = diagnostics.filter((d) => d.kind === "htf-load-short");
      expect(shorts).toHaveLength(1);
      expect(shorts[0]).toEqual({
        kind: "htf-load-short",
        symbol: "XAUUSD",
        detail: { tf: "H1", closedCount: w?.closedCount, required: 600 },
      });
      // Chua toi 5 phut: chua tu thu lai.
      await vi.advanceTimersByTimeAsync(299_000);
      expect(callsFor(provider, "1h")).toHaveLength(1);
      // Sau 5 phut: 1 lan tu thu lai, cua so leo thang 1500 bucket.
      await vi.advanceTimersByTimeAsync(1_000);
      const h1Calls = callsFor(provider, "1h");
      expect(h1Calls).toHaveLength(2);
      expect(h1Calls[1]!.to - h1Calls[1]!.from).toBe(1500 * H1);
      // Van short sau lan tu thu lai.
      expect(hub.warmupStatus("XAUUSD", "H1")).toMatchObject({
        ready: false,
        failed: false,
        short: true,
      });
    } finally {
      await hub.stop("XAUUSD");
    }
  });

  it("WARM-2: short van short sau lan tu thu lai -> khong tu thu lan 3; nut tay van chay, tai toan bo (khong seed)", async () => {
    vi.useFakeTimers();
    const provider = new FakeHtfProvider();
    provider.historyByTf["1h"] = htfCandles(NOW - 500 * H1, 500, H1);
    provider.historyByTf["4h"] = [];
    provider.historyByTf["1day"] = [];
    const { hub } = setup(provider);
    try {
      await hub.start("XAUUSD", provider);
      expect(callsFor(provider, "1h")).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(300_000); // 1 lan tu thu lai (1500)
      expect(callsFor(provider, "1h")).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(600_000); // them 10 phut — khong con timer tu dong
      expect(callsFor(provider, "1h")).toHaveLength(2);
      // Nut tay (T3 cho short): tai toan bo voi cua so 1000 — from =
      // now - 1000h (khong phai lastTs+bucket cua duong seed).
      await hub.reloadShortHtf("XAUUSD");
      const h1Calls = callsFor(provider, "1h");
      expect(h1Calls).toHaveLength(3);
      expect(h1Calls[2]!.to - h1Calls[2]!.from).toBe(1000 * H1);
      expect(hub.warmupStatus("XAUUSD", "H1")).toMatchObject({ short: true });
    } finally {
      await hub.stop("XAUUSD");
    }
  });

  it("WARM-3: M1 loi luc start -> historyFailed=true; tu thu lai sau 60s thanh cong -> historyFailed=false", async () => {
    vi.useFakeTimers();
    const provider = new FakeHtfProvider();
    provider.throwsTf.add("1m");
    provider.historyByTf["1m"] = m1Candles(NOW - 10 * MIN, 10, 4000);
    const { hub } = setup(provider);
    try {
      await hub.start("XAUUSD", provider);
      expect(hub.getSourceState("XAUUSD").historyFailed).toBe(true);
      expect(callsFor(provider, "1m")).toHaveLength(1);
      // Timer tu thu da len lich -> con luot (R5 §4: note dai).
      expect(hub.m1AutoRetryPending("XAUUSD")).toBe(true);
      // Het loi truoc 60s; chua toi moc retry.
      provider.throwsTf.delete("1m");
      await vi.advanceTimersByTimeAsync(59_000);
      expect(callsFor(provider, "1m")).toHaveLength(1);
      // Lan retry 1 (60s tu luc fail) thanh cong.
      await vi.advanceTimersByTimeAsync(1_000);
      expect(callsFor(provider, "1m")).toHaveLength(2);
      expect(hub.getSourceState("XAUUSD").historyFailed).toBe(false);
      expect(hub.candles("XAUUSD", 1)).toHaveLength(10);
      // Thanh cong roi: khong con timer retry M1 nao nua.
      expect(hub.m1AutoRetryPending("XAUUSD")).toBe(false);
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(callsFor(provider, "1m")).toHaveLength(2);
    } finally {
      await hub.stop("XAUUSD");
    }
  });

  it("WARM-4: M1 loi + reconnect thanh cong -> thu tai lai M1 ngay (T2 tieu 1 luot ngan sach)", async () => {
    vi.useFakeTimers();
    const provider = new FakeHtfProvider();
    provider.throwsTf.add("1m");
    provider.historyByTf["1m"] = m1Candles(NOW - 10 * MIN, 10, 4000);
    const { hub } = setup(provider);
    try {
      await hub.start("XAUUSD", provider);
      expect(hub.getSourceState("XAUUSD").historyFailed).toBe(true);
      expect(callsFor(provider, "1m")).toHaveLength(1);
      // Het loi truoc khi reconnect; reconnect chay T2 ngay.
      provider.throwsTf.delete("1m");
      provider.emitStatus("reconnecting");
      await vi.advanceTimersByTimeAsync(0);
      provider.emitStatus("connected");
      await vi.advanceTimersByTimeAsync(0);
      expect(callsFor(provider, "1m")).toHaveLength(2);
      expect(hub.getSourceState("XAUUSD").historyFailed).toBe(false);
      // Lan 1 da bi T2 tieu: den 60s tu luc fail khong co retry nao nua.
      await vi.advanceTimersByTimeAsync(60_000);
      expect(callsFor(provider, "1m")).toHaveLength(2);
    } finally {
      await hub.stop("XAUUSD");
    }
  });

  it("WARM-3b: M1 retry thu cong vuot ngan sach tu dong sau 2 lan tu dong that bai", async () => {
    vi.useFakeTimers();
    const provider = new FakeHtfProvider();
    provider.throwsTf.add("1m");
    const { hub } = setup(provider);
    try {
      await hub.start("XAUUSD", provider);
      expect(callsFor(provider, "1m")).toHaveLength(1);
      expect(hub.m1AutoRetryPending("XAUUSD")).toBe(true);
      await vi.advanceTimersByTimeAsync(60_000); // lan 1 (60s)
      expect(callsFor(provider, "1m")).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(120_000); // lan 2 (180s)
      expect(callsFor(provider, "1m")).toHaveLength(3);
      await vi.advanceTimersByTimeAsync(3_600_000); // het ngan sach
      expect(callsFor(provider, "1m")).toHaveLength(3);
      expect(hub.getSourceState("XAUUSD").historyFailed).toBe(true);
      // Het 2 luot tu dong: khong con timer -> co (R5 §4: note ngan).
      expect(hub.m1AutoRetryPending("XAUUSD")).toBe(false);
      // Thu cong (T3) vuot ngan sach; van loi nen historyFailed giu true.
      await hub.retryFailedM1("XAUUSD");
      expect(callsFor(provider, "1m")).toHaveLength(4);
      expect(hub.getSourceState("XAUUSD").historyFailed).toBe(true);
      // Thu cong that bai khong len lich tu dong lai -> van het luot.
      expect(hub.m1AutoRetryPending("XAUUSD")).toBe(false);
    } finally {
      await hub.stop("XAUUSD");
    }
  });
});

describe("Hotfix WS — gap cooldown + diagnostic + circuit-open (ADR-0050)", () => {
  /**
   * Slice H1/D1 §10.2: FakeProvider mac dinh tra [] cho HTF -> 0 nen
   * dong = fail (3 diagnostic htf-load-failed + T2 retry ton credit).
   * Seed 3 nen dong vao thu Hai 12:00 UTC gan nhat (thi truong mo,
   * nam trong ca 3 khoang tai H1/H4/D1) de HTF tai thanh cong nhu
   * provider that — cac test WS nay chi do ws-close/credit, khong do HTF.
   */
  function seedWeekdayCandles(provider: FakeProvider): void {
    const d = new Date(Date.now());
    const daysSinceMonday = (d.getUTCDay() + 6) % 7;
    let mondayNoon = Date.UTC(
      d.getUTCFullYear(),
      d.getUTCMonth(),
      d.getUTCDate() - daysSinceMonday,
      12,
      0,
      0,
    );
    if (mondayNoon > Date.now()) mondayNoon -= 7 * 86_400_000;
    provider.historyData = [0, 1, 2].map((i) => ({
      ts: mondayNoon + i * 3_600_000,
      o: 4000,
      h: 4001,
      l: 3999,
      c: 4000,
      v: 1,
      closed: true,
    }));
  }

  it("gap M1 va loi -> goi lai ngay khong goi history; sau 60s goi lai", async () => {
    const { hub } = makeHub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    const base = Math.floor(Date.now() / MIN) * MIN;
    const tick = (ts: number, price: number): Tick => ({
      symbol: "XAUUSD",
      ts,
      bid: price,
      last: price,
      volume: 5,
    });
    provider.emitTick(tick(base, 3669));
    provider.emitStatus("down");
    provider.emitTick(tick(base + 3 * MIN, 3670)); // nhay qua 2 phut
    expect(hub.candles("XAUUSD", 1).filter((c) => c.missing === true)).toHaveLength(2);
    provider.historyThrows = true;
    const callsBefore = provider.historyCalls.length;
    provider.emitStatus("connected");
    await sleep(50);
    expect(provider.historyCalls.length).toBe(callsBefore + 1);
    expect(hub.candles("XAUUSD", 1).filter((c) => c.missing === true)).toHaveLength(2);
    // Dong Date.now de dieu khien cooldown (khong dung fake timer —
    // start/async can timer that).
    const nowSpy = vi.spyOn(Date, "now");
    try {
      let nowMs = Date.now();
      nowSpy.mockImplementation(() => nowMs);
      // Goi lai ngay (chua du 60s) -> khong goi history.
      provider.emitStatus("down");
      provider.emitStatus("connected");
      await sleep(50);
      expect(provider.historyCalls.length).toBe(callsBefore + 1);
      // Sau 60s: goi lai duoc, va thanh cong.
      nowMs += 61_000;
      provider.historyThrows = false;
      provider.historyData = [1, 2].map((k) => ({
        ts: base + k * MIN,
        o: 1,
        h: 2,
        l: 1,
        c: 1.5,
        v: 10,
        closed: true,
      }));
      provider.emitStatus("down");
      provider.emitStatus("connected");
      await sleep(50);
      expect(provider.historyCalls.length).toBe(callsBefore + 2);
      expect(hub.candles("XAUUSD", 1).filter((c) => c.missing === true)).toHaveLength(0);
    } finally {
      nowSpy.mockRestore();
    }
    await hub.stop("XAUUSD");
  });

  it("Hub phat diagnostic + giu lastWsClose khi provider bao reconnecting/circuit-open", async () => {
    const { bus, hub } = makeHub();
    const provider = new FakeProvider();
    seedWeekdayCandles(provider);
    const diagnostics: DiagnosticEventPayload[] = [];
    bus.on("diagnostic", (p) => diagnostics.push(p));
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    expect(hub.getSourceState("XAUUSD").lastWsClose).toBeNull();
    provider.lastClose = { code: 1006, reason: "", atMs: Date.now(), attempt: 2 };
    provider.emitStatus("reconnecting");
    expect(hub.getSourceState("XAUUSD").lastWsClose).toEqual(provider.lastClose);
    // D-WARM-03: 3 nen seed moi khung < 600 nen tai xong ghi them
    // diagnostic "htf-load-short" — dem/kiểm tra rieng theo kind ws-close.
    const wsCloses = diagnostics.filter((d) => d.kind === "ws-close");
    expect(wsCloses).toHaveLength(1);
    expect(wsCloses[0]).toEqual({
      kind: "ws-close",
      symbol: "XAUUSD",
      detail: { code: 1006, reason: "", atMs: provider.lastClose.atMs, attempt: 2 },
    });
    // circuit-open cung cap nhat lastWsClose + den vang.
    provider.lastClose = { code: 1011, reason: "server error", atMs: Date.now(), attempt: 5 };
    provider.emitStatus("circuit-open");
    expect(hub.getSourceState("XAUUSD").lastWsClose?.code).toBe(1011);
    expect(hub.getSourceState("XAUUSD").providerStatus).toBe("circuit-open");
    expect(hub.getSourceState("XAUUSD").light).toBe("yellow");
    const wsCloses2 = diagnostics.filter((d) => d.kind === "ws-close");
    expect(wsCloses2).toHaveLength(2);
    expect(wsCloses2[1]?.detail["code"]).toBe(1011);
    await hub.stop("XAUUSD");
  });

  describe("Hotfix watchdog im lang WS (§10)", () => {
    // Moc thoi gian: MONDAY (thu Hai 30/11/2026 12:00 UTC) thi truong
    // mo; thu Bay 28/11/2026 12:00 UTC thi truong dong. Hub dung
    // ServerClock (= Date.now() + offset) nen mock Date.now() bang
    // spyOn de dieu khien "now" cua refreshStale (duong timer 1s cua
    // engine di qua getSourceState -> refreshStale).
    const SATURDAY = Date.UTC(2026, 10, 28, 12, 0, 0);

    it('thi truong mo + connected + im lang 31s -> forceClose("ws-silence") + diagnostic ws-silence {silenceMs, atMs}', async () => {
      const { bus, hub } = makeHub();
      const provider = new FakeProvider();
      // Slice H1/D1 §10.2: FakeProvider mac dinh tra [] cho HTF -> 0 nen
      // dong = fail -> 3 diagnostic htf-load-failed them vao danh sach,
      // lam lech dem chinh xac (chi muon dem ws-silence). Seed nhu 3 test
      // Hotfix WS ben tren de HTF tai thanh cong nhu provider that.
      seedWeekdayCandles(provider);
      const diagnostics: DiagnosticEventPayload[] = [];
      bus.on("diagnostic", (p) => diagnostics.push(p));
      // Mock gio TRUOC khi connected: watchdog tinh tuoi im lang tu
      // max(lastTickAt, lastConnectedAt) nen moc noi phai cung he MONDAY.
      const nowSpy = vi.spyOn(Date, "now").mockReturnValue(MONDAY);
      await hub.start("XAUUSD", provider);
      provider.emitStatus("connected");
      try {
        // Tick WS ve luc MONDAY (qua callback subscribe -> receivedWsTick).
        provider.emitTick({ symbol: "XAUUSD", ts: MONDAY, last: 3777.29 });
        // 31s sau, khong tick moi: getSourceState -> refreshStale -> watchdog.
        nowSpy.mockReturnValue(MONDAY + 31_000);
        hub.getSourceState("XAUUSD");
        expect(provider.forceCloseReason).toBe("ws-silence");
        // Mo phong provider dong socket sau forceClose: lastClose mang
        // silence + status reconnecting -> diagnostic ws-silence.
        // D-WARM-03: 3 nen seed moi khung < 600 nen tai xong ghi them
        // diagnostic "htf-load-short" — dem rieng theo kind ws-silence.
        const atMs = MONDAY + 31_000;
        provider.lastClose = { code: 1000, reason: "ws-silence", atMs, attempt: 0, silence: true };
        provider.emitStatus("reconnecting");
        const silences = diagnostics.filter((d) => d.kind === "ws-silence");
        expect(silences).toHaveLength(1);
        expect(silences[0]).toEqual({
          kind: "ws-silence",
          symbol: "XAUUSD",
          detail: { silenceMs: 31_000, atMs },
        });
      } finally {
        nowSpy.mockRestore();
      }
      await hub.stop("XAUUSD");
    });

    it("thi truong dong -> khong kich hoat du im lang > 30s", async () => {
      const { hub } = makeHub();
      const provider = new FakeProvider();
      await hub.start("XAUUSD", provider);
      provider.emitStatus("connected");
      const nowSpy = vi.spyOn(Date, "now").mockReturnValue(SATURDAY);
      try {
        provider.emitTick({ symbol: "XAUUSD", ts: SATURDAY, last: 3777.29 });
        nowSpy.mockReturnValue(SATURDAY + 60_000);
        hub.getSourceState("XAUUSD");
        expect(provider.forceCloseReason).toBeNull();
      } finally {
        nowSpy.mockRestore();
      }
      await hub.stop("XAUUSD");
    });

    it("status reconnecting / circuit-open -> khong kich hoat", async () => {
      const { hub } = makeHub();
      const provider = new FakeProvider();
      await hub.start("XAUUSD", provider);
      provider.emitStatus("connected");
      const nowSpy = vi.spyOn(Date, "now").mockReturnValue(MONDAY);
      try {
        provider.emitTick({ symbol: "XAUUSD", ts: MONDAY, last: 3777.29 });
        nowSpy.mockReturnValue(MONDAY + 31_000);
        provider.emitStatus("reconnecting");
        hub.getSourceState("XAUUSD");
        expect(provider.forceCloseReason).toBeNull();
        provider.emitStatus("circuit-open");
        hub.getSourceState("XAUUSD");
        expect(provider.forceCloseReason).toBeNull();
      } finally {
        nowSpy.mockRestore();
      }
      await hub.stop("XAUUSD");
    });

    it("socket moi: chua co tick nao -> khong ep dong trong 60s dau (cold start grace)", async () => {
      const { hub } = makeHub();
      const provider = new FakeProvider();
      await hub.start("XAUUSD", provider);
      provider.emitStatus("connected");
      const nowSpy = vi.spyOn(Date, "now").mockReturnValue(MONDAY);
      try {
        nowSpy.mockReturnValue(MONDAY + 60_000);
        hub.getSourceState("XAUUSD");
        expect(provider.forceCloseReason).toBeNull();
      } finally {
        nowSpy.mockRestore();
      }
      await hub.stop("XAUUSD");
    });

    it("unsubscribe -> watchdog dung (khong goi forceClose nua)", async () => {
      const { hub } = makeHub();
      const provider = new FakeProvider();
      await hub.start("XAUUSD", provider);
      provider.emitStatus("connected");
      const nowSpy = vi.spyOn(Date, "now").mockReturnValue(MONDAY);
      try {
        provider.emitTick({ symbol: "XAUUSD", ts: MONDAY, last: 3777.29 });
        await hub.stop("XAUUSD");
        nowSpy.mockReturnValue(MONDAY + 31_000);
        // State da xoa: getSourceState tra mac dinh, khong chay watchdog.
        hub.getSourceState("XAUUSD");
        expect(provider.forceCloseReason).toBeNull();
      } finally {
        nowSpy.mockRestore();
      }
    });

    it("tick REST (ingestTick, vd. poll bac XAGUSD) khong dem: WS chua bao gio dua du lieu -> khong ep dong", async () => {
      const { hub } = makeHub();
      const provider = new FakeProvider();
      await hub.start("XAUUSD", provider);
      provider.emitStatus("connected");
      const nowSpy = vi.spyOn(Date, "now").mockReturnValue(MONDAY);
      try {
        // Tick REST ve qua ingestTick (khong qua callback subscribe).
        hub.ingestTick("XAUUSD", { symbol: "XAUUSD", ts: MONDAY, last: 3777.29 });
        nowSpy.mockReturnValue(MONDAY + 31_000);
        hub.getSourceState("XAUUSD");
        expect(provider.forceCloseReason).toBeNull();
      } finally {
        nowSpy.mockRestore();
      }
      await hub.stop("XAUUSD");
    });
    it("regression grace: vua reconnect thi tuoi im lang tinh tu luc noi, khong ep dong vi lastTickAt cu", async () => {
      const { hub } = makeHub();
      const provider = new FakeProvider();
      seedWeekdayCandles(provider);
      const nowSpy = vi.spyOn(Date, "now").mockReturnValue(MONDAY);
      try {
        await hub.start("XAUUSD", provider);
        provider.emitStatus("connected");
        provider.emitTick({ symbol: "XAUUSD", ts: MONDAY, last: 3777.29 });
        // Rot luc +10s, noi lai luc +50s (lastTickAt da cu 50s).
        nowSpy.mockReturnValue(MONDAY + 10_000);
        provider.emitStatus("reconnecting");
        nowSpy.mockReturnValue(MONDAY + 50_000);
        provider.emitStatus("connected");
        // +55s: tick cu 55s nhung socket moi moi 5s -> an han, khong ep dong.
        nowSpy.mockReturnValue(MONDAY + 55_000);
        hub.getSourceState("XAUUSD");
        expect(provider.forceCloseReason).toBeNull();
        // +81s: socket moi im lang 31s ke tu luc noi -> watchdog kich hoat.
        nowSpy.mockReturnValue(MONDAY + 81_000);
        hub.getSourceState("XAUUSD");
        expect(provider.forceCloseReason).toBe("ws-silence");
      } finally {
        nowSpy.mockRestore();
      }
      await hub.stop("XAUUSD");
    });
  });

  it("Hub khong phat diagnostic khi provider khong theo doi lastClose", async () => {
    const { bus, hub } = makeHub();
    const provider = new FakeProvider();
    seedWeekdayCandles(provider);
    const diagnostics: DiagnosticEventPayload[] = [];
    bus.on("diagnostic", (p) => diagnostics.push(p));
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    provider.emitStatus("reconnecting");
    expect(hub.getSourceState("XAUUSD").lastWsClose).toBeNull();
    // D-WARM-03: 3 nen seed moi khung < 600 nen tai xong ghi them
    // diagnostic "htf-load-short" — test nay chi muon dem ws-close /
    // ws-silence (khong co cai nao).
    expect(
      diagnostics.filter((d) => d.kind === "ws-close" || d.kind === "ws-silence"),
    ).toHaveLength(0);
    await hub.stop("XAUUSD");
  });

  it("tham do thanh cong sau circuit-open -> ghi dung 1 credit ws-subscribe (khong thieu, khong trung)", async () => {
    const { hub } = makeHub();
    const provider = new FakeTwelveProvider();
    seedWeekdayCandles(provider);
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    await sleep(20);
    const before = hub.creditUsage().used;
    // Reconnect thuong: +1.
    provider.emitStatus("reconnecting");
    provider.emitStatus("connected");
    await sleep(20);
    expect(hub.creditUsage().used).toBe(before + 1);
    // Tham do thanh cong sau breaker: +1 (khong phai 0, khong phai 2).
    provider.emitStatus("circuit-open");
    provider.emitStatus("connected");
    await sleep(20);
    expect(hub.creditUsage().used).toBe(before + 2);
    await hub.stop("XAUUSD");
  });

  it("computeLight: circuit-open -> vang (khong phai do)", async () => {
    const { hub } = makeHub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("circuit-open");
    const state = hub.getSourceState("XAUUSD");
    expect(state.providerStatus).toBe("circuit-open");
    expect(state.light).toBe("yellow");
    expect(state.circuitState).toBeNull(); // FakeProvider khong co breaker
    await hub.stop("XAUUSD");
  });
});
