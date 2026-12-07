import { describe, expect, it } from "vitest";
import { EventBus } from "./event-bus.js";
import { ServerClock } from "./clock.js";
import { MarketDataHub } from "./market-data-hub.js";
import type { Candle, IMarketDataProvider, ObservableLike, ProviderStatus, Tick } from "./types.js";

const MONDAY = Date.UTC(2026, 10, 30, 12, 0, 0); // thu Hai 30/11/2026 12:00 UTC — vang mo cua
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** FakeProvider: ticks + status dieu khien duoc, history rong. */
class FakeProvider implements IMarketDataProvider {
  readonly id: string = "fake";
  private readonly observers = new Set<(s: ProviderStatus) => void>();
  private tickHandler: ((t: Tick) => void) | null = null;
  historyData: Candle[] = [];
  historyCalls = 0;
  serverTimeValue: number | null = MONDAY;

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
    return ["XAUUSD"];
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

  async history(
    _symbol: string,
    _tf: "1m" | "1h" | "4h" | "1day",
    from: number,
    to: number,
  ): Promise<Candle[]> {
    this.historyCalls++;
    return this.historyData.filter((c) => c.ts >= from && c.ts <= to).map((c) => ({ ...c }));
  }

  async serverTime(): Promise<number> {
    return this.serverTimeValue ?? Date.now();
  }
}

/** FakeProvider mang id "twelvedata" — de test ghi nhan credit. */
class FakeTwelveProvider extends FakeProvider {
  override readonly id = "twelvedata" as const;
}

/** FakeProvider mang id "binance" — credit cost 0. */
class FakeBinanceProvider extends FakeProvider {
  override readonly id = "binance" as const;
}

function makeHub(): MarketDataHub {
  return new MarketDataHub(new EventBus(), new ServerClock());
}

describe("Hub.ingestTick — V11-3 §1 (D-33)", () => {
  it("tick poll cap nhat gia nen chay, volume KHONG cong (du co truyen volume)", async () => {
    const hub = makeHub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);

    hub.ingestTick("XAUUSD", { symbol: "XAUUSD", ts: MONDAY, last: 4000 });
    const m1 = hub.candles("XAUUSD", 1);
    expect(m1).toHaveLength(1);
    expect(m1[0]).toMatchObject({ ts: MONDAY, o: 4000, h: 4000, l: 4000, c: 4000, v: 0 });
    expect(m1[0]?.volumeKind).toBe("unknown");

    // Poll tiep cung phut, gia cao hon, co truyen volume (tich luy
    // ngay cua /quote) — van KHONG cong vao nen.
    hub.ingestTick("XAUUSD", {
      symbol: "XAUUSD",
      ts: MONDAY + 30_000,
      last: 4002,
      volume: 1234,
    });
    const m1b = hub.candles("XAUUSD", 1);
    expect(m1b).toHaveLength(1);
    expect(m1b[0]).toMatchObject({ h: 4002, c: 4002, v: 0 });
    expect(m1b[0]?.volumeKind).toBe("unknown");
    hub.stop("XAUUSD");
  });

  it("tick poll chi co bid (khong last huu han): dung bid lam gia (priceMode XAUUSD = bid)", async () => {
    const hub = makeHub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    hub.ingestTick("XAUUSD", {
      symbol: "XAUUSD",
      ts: MONDAY,
      last: Number.NaN,
      bid: 4000,
      ask: 4002,
    });
    const m1 = hub.candles("XAUUSD", 1);
    expect(m1).toHaveLength(1);
    expect(m1[0]).toMatchObject({ o: 4000, c: 4000 });
    hub.stop("XAUUSD");
  });

  it("tick khong hop le bi bo, khong throw, khong doi nen, khong ghi ledger", async () => {
    const hub = makeHub();
    const provider = new FakeTwelveProvider();
    await hub.start("XAUUSD", provider);
    const usedBefore = hub.creditUsage().used;
    hub.ingestTick("XAUUSD", { symbol: "XAUUSD", ts: MONDAY, last: 4000 });
    expect(hub.candles("XAUUSD", 1)).toHaveLength(1);

    expect(() =>
      hub.ingestTick("XAUUSD", { symbol: "XAUUSD", ts: Number.NaN, last: 4001 }),
    ).not.toThrow();
    expect(() =>
      hub.ingestTick("XAUUSD", { symbol: "XAUUSD", ts: MONDAY, last: Number.NaN }),
    ).not.toThrow();
    expect(() =>
      hub.ingestTick("XAUUSD", { symbol: "XAUUSD", ts: Number.NaN, last: Number.NaN }),
    ).not.toThrow();
    const m1 = hub.candles("XAUUSD", 1);
    expect(m1).toHaveLength(1);
    expect(m1[0]).toMatchObject({ c: 4000, v: 0 });
    // ingestTick khong ghi ledger — chi poll thanh cong o engine moi ghi.
    expect(hub.creditUsage().used).toBe(usedBefore);
    hub.stop("XAUUSD");
  });

  it("symbol chua start: bo qua, khong throw, khong tao nen", async () => {
    const hub = makeHub();
    const provider = new FakeProvider();
    await hub.start("XAUUSD", provider);
    expect(() =>
      hub.ingestTick("BTCUSDT", { symbol: "BTCUSDT", ts: MONDAY, last: 90000 }),
    ).not.toThrow();
    expect(hub.candles("BTCUSDT", 1)).toEqual([]);
    hub.stop("XAUUSD");
  });
});

describe("L-06 — onStatus ghi ws-subscribe khi reconnecting -> connected (D-34)", () => {
  it("twelvedata: connect dau KHONG dem trung; moi reconnect +1; connected->connected +0", async () => {
    const hub = makeHub();
    const provider = new FakeTwelveProvider();
    // Slice H1/D1 §10.2: history rong -> HTF 0 nen = fail -> T2 retry
    // tren reconnect ton +3 credit, lam lech dem ws-subscribe cua test
    // nay. Seed 3 nen dong thu Hai de HTF tai thanh cong nhu provider that.
    provider.historyData = [1, 2, 3].map((i) => ({
      ts: MONDAY - i * 3_600_000,
      o: 4000,
      h: 4001,
      l: 3999,
      c: 4000,
      v: 1,
      closed: true,
    }));
    await hub.start("XAUUSD", provider);
    const afterStart = hub.creditUsage().used;

    provider.emitStatus("connected"); // down -> connected: start() da ghi
    await sleep(10);
    expect(hub.creditUsage().used).toBe(afterStart);

    provider.emitStatus("reconnecting");
    provider.emitStatus("connected");
    await sleep(10);
    expect(hub.creditUsage().used).toBe(afterStart + 1);

    provider.emitStatus("reconnecting");
    provider.emitStatus("connected");
    await sleep(10);
    expect(hub.creditUsage().used).toBe(afterStart + 2);

    provider.emitStatus("connected"); // connected -> connected: khong ghi
    await sleep(10);
    expect(hub.creditUsage().used).toBe(afterStart + 2);

    provider.emitStatus("down");
    provider.emitStatus("connected"); // down -> connected: khong ghi
    await sleep(10);
    expect(hub.creditUsage().used).toBe(afterStart + 2);
    hub.stop("XAUUSD");
  });

  it("binance: reconnect ghi 0 credit (creditCost = 0)", async () => {
    const hub = makeHub();
    const provider = new FakeBinanceProvider();
    await hub.start("XAUUSD", provider);
    expect(hub.creditUsage().used).toBe(0);
    provider.emitStatus("connected");
    provider.emitStatus("reconnecting");
    provider.emitStatus("connected");
    await sleep(10);
    expect(hub.creditUsage().used).toBe(0);
    hub.stop("XAUUSD");
  });

  it("stop roi moi emit status: khong ghi, khong throw", async () => {
    const hub = makeHub();
    const provider = new FakeTwelveProvider();
    await hub.start("XAUUSD", provider);
    const afterStart = hub.creditUsage().used;
    hub.stop("XAUUSD");
    provider.emitStatus("reconnecting");
    provider.emitStatus("connected");
    await sleep(10);
    expect(hub.creditUsage().used).toBe(afterStart);
  });
});
