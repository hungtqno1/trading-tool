import { describe, expect, it } from "vitest";
import { InMemoryCandleStore } from "./candle-store.js";
import { IngestionService, type IngestionTimer } from "./ingestion.js";
import type { Candle, IMarketDataProvider, ObservableLike, ProviderStatus } from "./types.js";

const MIN = 60_000;
/** Thu Hai 30/11/2026 12:00 UTC — vang mo cua. */
const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);
const LAST_CLOSED = NOW - MIN; // 11:59

function candle(ts: number, price: number): Candle {
  return { ts, o: price, h: price + 1, l: price - 1, c: price + 0.5, v: 10, closed: true };
}

/** FakeProvider: history tra du lieu cho truoc trong khoang [from, to]. */
class FakeProvider implements IMarketDataProvider {
  readonly id = "twelvedata";
  historyData: Candle[] = [];
  historyCalls: { from: number; to: number }[] = [];
  failHistory = false;

  get status$(): ObservableLike<ProviderStatus> {
    return { subscribe: () => () => {} };
  }

  async symbols(): Promise<string[]> {
    return ["XAUUSD"];
  }

  async connect(): Promise<void> {}

  subscribe(): () => void {
    return () => {};
  }

  async history(_symbol: string, _tf: "1m", from: number, to: number): Promise<Candle[]> {
    this.historyCalls.push({ from, to });
    if (this.failHistory) throw new Error("fake history loi");
    return this.historyData.filter((c) => c.ts >= from && c.ts <= to).map((c) => ({ ...c }));
  }

  async serverTime(): Promise<number> {
    return NOW;
  }
}

/** Dong ho gia: timer inject duoc, chi chay khi goi advance(). */
class FakeTimer implements IngestionTimer {
  private nextId = 1;
  private readonly handlers = new Map<number, { fn: () => void; ms: number; elapsed: number }>();

  setInterval(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.handlers.set(id, { fn, ms, elapsed: 0 });
    return id;
  }

  clearInterval(handle: unknown): void {
    this.handlers.delete(handle as number);
  }

  get count(): number {
    return this.handlers.size;
  }

  advance(ms: number): void {
    for (const h of [...this.handlers.values()]) {
      h.elapsed += ms;
      while (h.elapsed >= h.ms) {
        h.elapsed -= h.ms;
        h.fn();
      }
    }
  }
}

/** Xa het microtask (history async) ma khong dung timer that. */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

function fullDay(from: number, count: number): Candle[] {
  return Array.from({ length: count }, (_, i) => candle(from + i * MIN, 4000 + i));
}

function setup(opts?: {
  symbols?: (string | { symbol: string; intervalMs?: number })[];
  intervalMs?: number;
  lookbackMinutes?: number;
  retentionDays?: number;
}) {
  const store = new InMemoryCandleStore();
  const provider = new FakeProvider();
  const timer = new FakeTimer();
  const errors: { symbol: string; err: unknown }[] = [];
  const service = new IngestionService(
    {
      symbols: opts?.symbols ?? ["XAUUSD"],
      intervalMs: opts?.intervalMs ?? 60_000,
      lookbackMinutes: opts?.lookbackMinutes ?? 120,
      retentionDays: opts?.retentionDays,
    },
    {
      getProvider: (symbol) => (symbol === "XAUUSD" ? provider : undefined),
      store,
      timer,
      now: () => NOW,
      onError: (symbol, err) => {
        errors.push({ symbol, err });
      },
    },
  );
  return { store, provider, timer, errors, service };
}

describe("runCycle — tai nen M1 moi qua history() cua nguon chinh", () => {
  it("lan dau tai lookback 120 phut, chi den nen da dong (khong lay phut dang chay)", async () => {
    const { store, provider, service } = setup();
    // Du lieu ca phut dang chay 12:00 — ingestion khong duoc lay phut nay.
    provider.historyData = fullDay(LAST_CLOSED - 119 * MIN, 121);
    await service.runCycle(NOW);
    expect(provider.historyCalls).toEqual([{ from: LAST_CLOSED - 119 * MIN, to: LAST_CLOSED }]);
    expect(store.count("XAUUSD")).toBe(120);
    expect(store.latest("XAUUSD")?.ts).toBe(LAST_CLOSED);
    expect(store.get("XAUUSD", NOW, NOW)).toEqual([]);
  });

  it("lan 2 chi tai phan moi tu watermark (khong tai lai toan bo)", async () => {
    const { store, provider, service } = setup();
    provider.historyData = fullDay(LAST_CLOSED - 119 * MIN, 120);
    await service.runCycle(NOW);
    const later = NOW + 5 * MIN;
    provider.historyData = fullDay(LAST_CLOSED + MIN, 5);
    await service.runCycle(later);
    expect(provider.historyCalls[1]).toEqual({ from: LAST_CLOSED + MIN, to: later - MIN });
    expect(store.count("XAUUSD")).toBe(125);
  });

  it("lan dau: neu store da co nen thi tai tiep sau nen moi nhat, khong tai lookback", async () => {
    const { store, provider, service } = setup();
    store.save("XAUUSD", fullDay(LAST_CLOSED - 9 * MIN, 10));
    provider.historyData = fullDay(LAST_CLOSED + MIN, 3);
    await service.runCycle(NOW + 3 * MIN);
    expect(provider.historyCalls).toEqual([{ from: LAST_CLOSED + MIN, to: NOW + 2 * MIN }]);
    expect(store.count("XAUUSD")).toBe(13);
  });

  it("chua co phut moi dong thi khong goi history", async () => {
    const { provider, service } = setup();
    provider.historyData = fullDay(LAST_CLOSED - 119 * MIN, 120);
    await service.runCycle(NOW);
    const calls = provider.historyCalls.length;
    await service.runCycle(NOW + 30_000); // van trong phut 12:00
    expect(provider.historyCalls).toHaveLength(calls);
  });
});

describe("loi — watermark khong tien, chu ky sau tai lai cung cua so", () => {
  it("history loi thi ghi lastError, goi onError, khong mat du lieu", async () => {
    const { store, provider, errors, service } = setup();
    provider.historyData = fullDay(LAST_CLOSED - 119 * MIN, 120);
    provider.failHistory = true;
    await service.runCycle(NOW);
    expect(store.count("XAUUSD")).toBe(0);
    expect(service.status().lastError["XAUUSD"]).toBe("fake history loi");
    expect(errors).toHaveLength(1);
    // Khoi phuc: chu ky sau tai lai dung cua so cu.
    provider.failHistory = false;
    await service.runCycle(NOW);
    expect(store.count("XAUUSD")).toBe(120);
    expect(service.status().lastError).toEqual({});
    expect(provider.historyCalls).toHaveLength(2);
    expect(provider.historyCalls[1]).toEqual(provider.historyCalls[0]);
  });

  it("symbol khong co provider thi ghi loi, khong throw", async () => {
    const store = new InMemoryCandleStore();
    const service = new IngestionService(
      { symbols: ["BTCUSDT"], intervalMs: 60_000 },
      { getProvider: () => undefined, store, now: () => NOW },
    );
    await service.runCycle(NOW);
    expect(service.status().lastError["BTCUSDT"]).toMatch(/Khong co provider/);
  });
});

describe("patchGaps / backfill — va lo hong chu dong qua CandleStore.findGaps", () => {
  it("patchGaps chi tai dung khoang thieu, sau do khong con gap", async () => {
    const { store, provider, service } = setup();
    store.save(
      "XAUUSD",
      fullDay(LAST_CLOSED - 9 * MIN, 10).filter((_, i) => i !== 4 && i !== 5),
    );
    provider.historyData = fullDay(LAST_CLOSED - 9 * MIN, 10);
    const saved = await service.patchGaps("XAUUSD", LAST_CLOSED - 9 * MIN, LAST_CLOSED);
    expect(saved).toBe(2);
    expect(store.findGaps("XAUUSD", LAST_CLOSED - 9 * MIN, LAST_CLOSED)).toEqual([]);
    expect(store.count("XAUUSD")).toBe(10);
  });

  it("backfill tai 1 khoang tuy y va luu nen dong", async () => {
    const { store, provider, service } = setup();
    provider.historyData = fullDay(LAST_CLOSED - 4 * MIN, 5).map((c) => ({
      ...c,
      closed: false,
    }));
    const saved = await service.backfill("XAUUSD", LAST_CLOSED - 4 * MIN, LAST_CLOSED);
    expect(saved).toBe(5);
    expect(store.get("XAUUSD", LAST_CLOSED - 4 * MIN, LAST_CLOSED).every((c) => c.closed)).toBe(
      true,
    );
  });

  it("patchGaps khong co provider thi throw", async () => {
    const store = new InMemoryCandleStore();
    const service = new IngestionService(
      { symbols: ["BTCUSDT"], intervalMs: 60_000 },
      { getProvider: () => undefined, store, now: () => NOW },
    );
    await expect(service.patchGaps("BTCUSDT", 0, MIN)).rejects.toThrow(/Khong co provider/);
  });
});

describe("prune — moi chu ky cat nen cu hon 180 ngay", () => {
  it("runCycle prune nen cu hon 180 ngay, giu nen trong han", async () => {
    const { store, provider, service } = setup();
    const oldTs = NOW - 181 * 86_400_000;
    store.save("XAUUSD", [candle(oldTs, 3000), candle(NOW - 10 * MIN, 4000)]);
    provider.historyData = [];
    await service.runCycle(NOW);
    expect(service.status().lastPruned).toBe(1);
    expect(store.count("XAUUSD")).toBe(1);
    expect(store.latest("XAUUSD")?.ts).toBe(NOW - 10 * MIN);
  });
});

describe("start/stop — lich chay bang timer inject duoc", () => {
  it("start 2 lan chi tao 1 timer; advance chay chu ky; stop dung sach", async () => {
    const { store, provider, timer, service } = setup({ intervalMs: 60_000 });
    provider.historyData = fullDay(LAST_CLOSED - 119 * MIN, 120);
    service.start();
    service.start();
    expect(timer.count).toBe(1);
    expect(service.isRunning).toBe(true);
    timer.advance(60_000);
    await flush();
    expect(store.count("XAUUSD")).toBe(120);
    expect(service.status().lastRunAt).toBe(NOW);
    service.stop();
    expect(timer.count).toBe(0);
    expect(service.isRunning).toBe(false);
    timer.advance(600_000);
    await flush();
    expect(provider.historyCalls).toHaveLength(1); // khong chay them sau stop
  });

  it("2 symbol khac interval thi co 2 timer rieng", () => {
    const store = new InMemoryCandleStore();
    const timer = new FakeTimer();
    const provider = new FakeProvider();
    const service = new IngestionService(
      {
        symbols: [
          { symbol: "XAUUSD", intervalMs: 60_000 },
          { symbol: "BTCUSDT", intervalMs: 300_000 },
        ],
        intervalMs: 60_000,
      },
      {
        getProvider: (symbol) => (symbol === "XAUUSD" ? provider : undefined),
        store,
        timer,
        now: () => NOW,
      },
    );
    service.start();
    expect(timer.count).toBe(2);
    expect(service.status().symbols).toEqual(["XAUUSD", "BTCUSDT"]);
    service.stop();
    expect(timer.count).toBe(0);
  });

  it("cau hinh sai thi throw: interval <= 0, trung symbol", () => {
    const store = new InMemoryCandleStore();
    expect(
      () =>
        new IngestionService(
          { symbols: ["XAUUSD"], intervalMs: 0 },
          { getProvider: () => undefined, store },
        ),
    ).toThrow();
    expect(
      () =>
        new IngestionService(
          { symbols: ["XAUUSD", "XAUUSD"], intervalMs: 60_000 },
          { getProvider: () => undefined, store },
        ),
    ).toThrow(/Trung symbol/);
  });
});

describe("GĐ6 — loc nen filler cuoi tuan khi ingestion (ADR-0025)", () => {
  it("runCycle: nen filler thu Bay bi loai, chi luu nen that thu Hai", async () => {
    const { store, provider, service } = setup({ lookbackMinutes: 4320 });
    // Cua so tai: thu Bay 28/11 ~12:00 -> thu Hai 30/11 11:59.
    const filler: Candle[] = [];
    for (let i = 0; i < 40; i++) {
      filler.push({
        ts: Date.UTC(2026, 10, 28, 12, i, 0),
        o: 3654.5,
        h: 3654.55,
        l: 3654.5,
        c: 3654.5 + (i % 7) * 0.01,
        v: 5,
        closed: true,
      });
    }
    const monday: Candle[] = [];
    for (let i = 0; i < 120; i++) {
      const ts = Date.UTC(2026, 10, 30, 10, 0, 0) + i * MIN;
      monday.push(candle(ts, 3670 + i * 0.01));
    }
    provider.historyData = [...filler, ...monday];
    await service.runCycle(NOW);
    expect(store.count("XAUUSD")).toBe(120);
    expect(
      store.get("XAUUSD", Date.UTC(2026, 10, 28, 0, 0, 0), Date.UTC(2026, 10, 28, 23, 59, 0)),
    ).toEqual([]);
  });
});
