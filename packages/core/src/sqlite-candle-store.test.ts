import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { InMemoryCandleStore, M1_RETENTION_DAYS, retentionCutoff } from "./candle-store.js";
import { buildMarketSnapshotRow, type MarketSnapshotRow } from "./snapshot-fingerprint.js";
import { createSqlJsDb, loadSqlJs } from "./sqlite-db.js";
import {
  SqlJsCandleStore,
  ensureMarketSnapshotsSchema,
  migrateCandleStore,
} from "./sqlite-candle-store.js";
import { migrateToLatest } from "./sqlite-migrations.js";
import { openNodeSqliteFile } from "./sqlite-node-io.js";
import type { Candle } from "./types.js";

const MIN = 60_000;
const T0 = Date.UTC(2026, 10, 30, 10, 0, 0); // thu Hai 30/11/2026 10:00 UTC

const sqlJsPromise = loadSqlJs();

async function openMemoryStore(): Promise<SqlJsCandleStore> {
  const sqlJs = await sqlJsPromise;
  return new SqlJsCandleStore(createSqlJsDb(sqlJs));
}

function candle(ts: number, price: number, overrides: Partial<Candle> = {}): Candle {
  return {
    ts,
    o: price,
    h: price + 1,
    l: price - 1,
    c: price + 0.5,
    v: 10,
    closed: true,
    ...overrides,
  };
}

function range(from: number, count: number, base = 4000): Candle[] {
  return Array.from({ length: count }, (_, i) => candle(from + i * MIN, base + i));
}

describe("SqlJsCandleStore — luu / doc M1 (khop hop dong InMemory)", () => {
  it("save + get tra nen theo khoang, sap xep theo ts, ban sao khong anh huong store", async () => {
    const store = await openMemoryStore();
    const five = range(T0, 5);
    expect(store.save("XAUUSD", [...five].reverse())).toBe(5);
    const got = store.get("XAUUSD", T0, T0 + 4 * MIN);
    expect(got.map((c) => c.ts)).toEqual(five.map((c) => c.ts));
    expect(store.count("XAUUSD")).toBe(5);
    expect(store.symbols()).toEqual(["XAUUSD"]);
    got[0]!.c = 99999;
    expect(store.get("XAUUSD", T0, T0)[0]?.c).not.toBe(99999);
  });

  it("save trung ts thi ghi de; save rong tra 0", async () => {
    const store = await openMemoryStore();
    store.save("XAUUSD", [candle(T0, 4000)]);
    store.save("XAUUSD", [candle(T0, 4010)]);
    expect(store.count("XAUUSD")).toBe(1);
    expect(store.get("XAUUSD", T0, T0)[0]?.c).toBe(4010.5);
    expect(store.save("XAUUSD", [])).toBe(0);
  });

  it("get ngoai khoang tra rong; latest/clear theo symbol", async () => {
    const store = await openMemoryStore();
    store.save("XAUUSD", range(T0, 3));
    store.save("BTCUSDT", range(T0, 2));
    expect(store.get("XAUUSD", T0 + 10 * MIN, T0 + 20 * MIN)).toEqual([]);
    expect(store.get("BTCUSDT", T0, T0 + 2 * MIN)).toHaveLength(2);
    expect(store.latest("ETHUSDT")).toBeNull();
    expect(store.latest("XAUUSD")?.ts).toBe(T0 + 2 * MIN);
    store.clear("XAUUSD");
    expect(store.count("XAUUSD")).toBe(0);
    expect(store.latest("XAUUSD")).toBeNull();
    expect(store.count("BTCUSDT")).toBe(2);
  });

  it("giu co missing/gapFilled/closed khi doc lai", async () => {
    const store = await openMemoryStore();
    store.save("XAUUSD", [
      candle(T0, 4000, { missing: true }),
      candle(T0 + MIN, 4001, { gapFilled: true }),
      candle(T0 + 2 * MIN, 4002, { closed: false }),
    ]);
    const got = store.get("XAUUSD", T0, T0 + 2 * MIN);
    expect(got[0]?.missing).toBe(true);
    expect(got[0]?.closed).toBe(true);
    expect(got[1]?.gapFilled).toBe(true);
    expect(got[2]?.closed).toBe(false);
    expect(got[2]?.missing).toBeUndefined();
  });

  it("findGaps chi cac khoang phut thieu, gop phut lien nhau", async () => {
    const store = await openMemoryStore();
    store.save("XAUUSD", [
      candle(T0, 4000),
      candle(T0 + 3 * MIN, 4003),
      candle(T0 + 4 * MIN, 4004),
    ]);
    expect(store.findGaps("XAUUSD", T0, T0 + 4 * MIN)).toEqual([
      { from: T0 + MIN, to: T0 + 2 * MIN },
    ]);
    expect(store.findGaps("BTCUSDT", T0, T0 + 2 * MIN)).toEqual([{ from: T0, to: T0 + 2 * MIN }]);
    expect(store.findGaps("XAUUSD", T0, T0 + 4 * MIN).length).toBe(1);
  });

  it("getAggregated gop M5 tu M1 da dong, bo nen dang chay", async () => {
    const store = await openMemoryStore();
    const m1 = range(T0, 6);
    m1[5] = candle(T0 + 5 * MIN, 4005, { closed: false });
    store.save("XAUUSD", m1);
    const m5 = store.getAggregated("XAUUSD", 5, T0, T0 + 5 * MIN);
    expect(m5).toHaveLength(1);
    expect(m5[0]?.ts).toBe(T0);
    expect(m5[0]?.c).toBe(4004.5);
  });

  it("prune xoa nen cu hon moc, tra so nen da xoa", async () => {
    const store = await openMemoryStore();
    store.save("XAUUSD", range(T0, 5));
    expect(store.prune(T0 + 2 * MIN)).toBe(2);
    expect(store.count("XAUUSD")).toBe(3);
    expect(store.get("XAUUSD", T0, T0 + 4 * MIN)[0]?.ts).toBe(T0 + 2 * MIN);
    expect(store.prune(T0 + 2 * MIN)).toBe(0);
  });

  it("save 5000 nen 1 lan dung (giao dich hang loat)", async () => {
    const store = await openMemoryStore();
    const batch = range(T0, 5000);
    expect(store.save("XAUUSD", batch)).toBe(5000);
    expect(store.count("XAUUSD")).toBe(5000);
    expect(store.latest("XAUUSD")?.ts).toBe(T0 + 4999 * MIN);
  });
});

describe("SqlJsCandleStore — ben qua file (dong/mo lai)", () => {
  it("ghi -> dong -> mo lai -> doc lai dung", async () => {
    const dir = mkdtempSync(join(tmpdir(), "goldpulse-sqlite-"));
    const path = join(dir, "goldpulse.db");
    const first = await openNodeSqliteFile(path);
    first.candles.save("XAUUSD", range(T0, 10));
    first.candles.save("BTCUSDT", range(T0, 4, 90000));
    first.close();
    const second = await openNodeSqliteFile(path);
    expect(second.candles.count("XAUUSD")).toBe(10);
    expect(second.candles.count("BTCUSDT")).toBe(4);
    expect(second.candles.get("XAUUSD", T0, T0 + 9 * MIN).map((c) => c.c)).toEqual(
      range(T0, 10).map((c) => c.c),
    );
    expect(second.candles.latest("BTCUSDT")?.ts).toBe(T0 + 3 * MIN);
    second.close();
  });

  it("prune 180 ngay: nen 200 ngay truoc bi xoa, nen moi giu lai (ke ca sau mo lai)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "goldpulse-sqlite-"));
    const path = join(dir, "goldpulse.db");
    const now = T0;
    const cutoff = retentionCutoff(now, M1_RETENTION_DAYS);
    const oldTs = cutoff - 20 * 86_400_000; // 200 ngay truoc
    const first = await openNodeSqliteFile(path);
    first.candles.save("XAUUSD", [candle(oldTs, 3900), ...range(T0 - 5 * MIN, 5)]);
    expect(first.candles.count("XAUUSD")).toBe(6);
    expect(first.candles.prune(cutoff)).toBe(1);
    first.close();
    const second = await openNodeSqliteFile(path);
    expect(second.candles.count("XAUUSD")).toBe(5);
    expect(second.candles.get("XAUUSD", oldTs, oldTs)).toEqual([]);
    second.close();
  });

  it("migration tu InMemoryCandleStore: du lieu cu sang het, mo lai van con", async () => {
    const dir = mkdtempSync(join(tmpdir(), "goldpulse-sqlite-"));
    const path = join(dir, "goldpulse.db");
    const mem = new InMemoryCandleStore();
    mem.save("XAUUSD", range(T0, 100));
    mem.save("BTCUSDT", range(T0, 50, 90000));
    const file = await openNodeSqliteFile(path);
    expect(migrateCandleStore(mem, file.candles)).toBe(150);
    file.close();
    const reopened = await openNodeSqliteFile(path);
    expect(reopened.candles.count("XAUUSD")).toBe(100);
    expect(reopened.candles.count("BTCUSDT")).toBe(50);
    // Chay lai migration: ghi de cung ts, khong nhan doi.
    expect(migrateCandleStore(mem, reopened.candles)).toBe(150);
    expect(reopened.candles.count("XAUUSD")).toBe(100);
    reopened.close();
  });

  it("migration kho trong tra 0; chunkDays khong hop le thi throw", async () => {
    const store = await openMemoryStore();
    expect(migrateCandleStore(new InMemoryCandleStore(), store)).toBe(0);
    expect(() => migrateCandleStore(new InMemoryCandleStore(), store, 0)).toThrow("> 0");
  });
});

describe("SqlJsCandleStore — market_snapshots (V11-1, TC-23)", () => {
  function snapshot(ts: number, overrides: Partial<MarketSnapshotRow> = {}): MarketSnapshotRow {
    return buildMarketSnapshotRow({
      symbol: "XAUUSD",
      provider: "twelvedata",
      timeframe: "M1",
      ts,
      bid: 3669,
      ask: 3669.5,
      last: 3669.25,
      spread: 0.5,
      dataAgeMs: 1200,
      quality: {
        dataAgeMs: 1200,
        stale: false,
        hasUnpatchedGap: false,
        spread: 0.5,
        spreadAbnormal: false,
        volumeKind: "tick",
        volumeUnusable: false,
        providerDown: false,
      },
      fingerprint: {
        dataSource: "twelvedata",
        fromTs: ts - 119 * MIN,
        toTs: ts,
        candleCount: 120,
      },
      ...overrides,
    });
  }

  it("save + get tra lai dung dong (bid/ask/spread + quality_flags)", async () => {
    const store = await openMemoryStore();
    const row = snapshot(T0);
    store.saveMarketSnapshot(row);
    const got = store.getMarketSnapshot(row.id);
    expect(got).toEqual(row);
    expect(got?.spread).toBe(0.5);
    const flags = JSON.parse(got?.qualityFlags ?? "{}") as { candleCount?: number };
    expect(flags.candleCount).toBe(120);
  });

  it("save cung id thi ghi de; get id chua co tra null", async () => {
    const store = await openMemoryStore();
    const row = snapshot(T0);
    store.saveMarketSnapshot(row);
    store.saveMarketSnapshot({ ...row, last: 3700 });
    expect(store.getMarketSnapshot(row.id)?.last).toBe(3700);
    expect(store.getMarketSnapshot("XAUUSD|M1|999")).toBeNull();
  });

  it("listMarketSnapshots loc theo symbol + khoang, sap xep theo ts", async () => {
    const store = await openMemoryStore();
    store.saveMarketSnapshot(snapshot(T0));
    store.saveMarketSnapshot(snapshot(T0 + 2 * MIN));
    store.saveMarketSnapshot(snapshot(T0 + MIN, { symbol: "BTCUSDT", provider: "binance" }));
    const list = store.listMarketSnapshots("XAUUSD", T0, T0 + 2 * MIN);
    expect(list.map((r) => r.ts)).toEqual([T0, T0 + 2 * MIN]);
    expect(store.listMarketSnapshots("XAUUSD", T0, T0)).toHaveLength(1);
    expect(store.listMarketSnapshots("BTCUSDT", T0, T0 + 2 * MIN)).toHaveLength(1);
  });

  it("DDL market_snapshots cua store khop DDL G1_MIGRATION (khong lech cot)", async () => {
    const sqlJs = await sqlJsPromise;
    const viaMigration = createSqlJsDb(sqlJs);
    migrateToLatest(viaMigration);
    const viaStore = createSqlJsDb(sqlJs);
    ensureMarketSnapshotsSchema(viaStore);
    const columns = (db: ReturnType<typeof createSqlJsDb>): string[] =>
      db
        .all(`PRAGMA table_info(market_snapshots)`)
        .map((r) => `${String(r["name"])}:${String(r["type"])}:${String(r["pk"])}`);
    expect(columns(viaStore)).toEqual(columns(viaMigration));
    viaMigration.close();
    viaStore.close();
  });
});
