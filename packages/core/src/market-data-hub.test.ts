import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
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
import type { Candle, IMarketDataProvider, ObservableLike, ProviderStatus, Tick } from "./types.js";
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
  historyCalls: { from: number; to: number }[] = [];
  /** history() throw neu true (test loi preload, HOTFIX #2 ADR-0032). */
  historyThrows = false;
  /** serverTime() tra gia tri nay neu dat; null thi tra Date.now(). */
  serverTimeValue: number | null = null;
  /** serverTime() throw neu true (test loi dong bo clock). */
  serverTimeThrows = false;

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
    this.historyCalls.push({ from, to });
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
    expect(provider.historyCalls).toHaveLength(1);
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
    expect(provider.historyCalls).toHaveLength(1);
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
    expect(provider.historyCalls).toHaveLength(1);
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
    const { hub } = makeV11Hub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    provider.emitStatus("connected");
    // Dung tick gio thuc (nhu TC-10) de latency ~ 0 — tick o moc
    // fixture qua khu se lam latency lon -> den vang, khong phai xanh.
    const base = Math.floor(Date.now() / MIN) * MIN;
    provider.emitTick(tick(base, 3669));
    expect(hub.getSourceState("XAUUSD", base + 21_000).providerStatus).toBe("down");
    // Tick hoi phuc phai o moc "hien tai" that (Date.now()), khong phai
    // base+25s — chay test vao cuoi phut thi base+25s da o qua khu,
    // latency > 1s se lam den vang (flake theo gio wall-clock).
    const nowMs = Date.now();
    provider.emitTick(tick(nowMs, 3670));
    const s = hub.getSourceState("XAUUSD", nowMs);
    expect(s.stale).toBe(false);
    expect(s.providerStatus).toBe("connected");
    expect(s.light).toBe("green");
    expect(hub.alertsPaused("XAUUSD", nowMs)).toBe(false);
    expect(hub.isDataReliable("XAUUSD", nowMs - (nowMs % MIN), nowMs)).toBe(true);
    await hub.stop("XAUUSD");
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

  it("credit (L3): start() ghi quote 1 + history 1 + ws 1 = 3; canh bao 800 + dung poll silver", async () => {
    const { bus, hub } = makeV11Hub({ preloadHistory: true });
    const warnings: { used: number; remaining: number; cap: number }[] = [];
    const exceeded: { used: number; cap: number }[] = [];
    bus.on("credit:warning", (p) => warnings.push(p));
    bus.on("credit:exceeded", (p) => exceeded.push(p));
    const provider = new FakeTwelveProvider();
    await hub.start("XAUUSD", provider);
    // start(): serverTime sync (quote 1) + preload history (1) + WS subscribe (1).
    const usage = hub.creditUsage();
    expect(usage.used).toBe(3);
    expect(usage.cap).toBe(800);
    expect(usage.remaining).toBe(797);
    expect(usage.nearCap).toBe(false);
    expect(usage.exceeded).toBe(false);
    expect(usage.silverPollingStopped).toBe(false);
    expect(hub.silverPollingAllowed()).toBe(true);

    // Gan cap: +697 = 700 (con 100 <= 100) -> warning 1 lan, chua vuot.
    // Warning ban o lan goi vuot nguong dau tien: used 700 (con 100).
    for (let i = 0; i < 697; i++) hub.recordCreditUse("twelvedata", "history", "XAGUSD");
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
      currency: "USD",
      source: "manual",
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
