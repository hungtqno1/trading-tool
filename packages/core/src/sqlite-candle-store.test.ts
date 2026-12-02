import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { InMemoryCandleStore, M1_RETENTION_DAYS, retentionCutoff } from "./candle-store.js";
import { buildMarketSnapshotRow, type MarketSnapshotRow } from "./snapshot-fingerprint.js";
import { createSqlJsDb, loadSqlJs } from "./sqlite-db.js";
import {
  SqlJsCandleStore,
  SqlJsContractSpecStore,
  SqlJsHtfStore,
  ensureContractSpecsSchema,
  ensureHtfSchema,
  ensureMarketSnapshotsSchema,
  fromDbContractSource,
  migrateCandleStore,
  toDbContractSource,
} from "./sqlite-candle-store.js";
import { CANDLES_HTF_SCHEMA, CONTRACT_SPECS_SCHEMA, migrateToLatest } from "./sqlite-migrations.js";
import { openNodeSqliteFile } from "./sqlite-node-io.js";
import type { Candle } from "./types.js";
import type { ContractSpec } from "./contract-specs.js";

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

const H1 = 3_600_000;

function htfCandle(ts: number, price: number): Candle {
  return { ts, o: price, h: price + 1, l: price - 1, c: price + 0.5, v: 0, closed: true };
}

function spec(symbol: string, overrides: Partial<ContractSpec> = {}): ContractSpec {
  return {
    symbol,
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
    fetchedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function normalizeDdl(sql: string): string {
  return sql.replace(/\s+/g, " ").trim();
}

describe("SqlJsCandleStore — nen HTF (V11-1b §3)", () => {
  it("saveHtf + getHtf + latestHtf + countHtf theo (symbol, provider, tf)", async () => {
    const store = await openMemoryStore();
    expect(
      store.saveHtf("XAUUSD", "twelvedata", "H1", [
        htfCandle(3 * H1, 4002),
        htfCandle(1 * H1, 4000),
      ]),
    ).toBe(2);
    expect(store.getHtf("XAUUSD", "twelvedata", "H1", 0, 10 * H1).map((c) => c.ts)).toEqual([
      1 * H1,
      3 * H1,
    ]);
    expect(store.latestHtf("XAUUSD", "twelvedata", "H1")?.ts).toBe(3 * H1);
    expect(store.countHtf("XAUUSD", "twelvedata", "H1")).toBe(2);
    expect(store.latestHtf("XAUUSD", "twelvedata", "H4")).toBeNull();
  });

  it("provider khac khong ghi de; saveHtf ghi de cung khoa; saveHtfIfAbsent giu nen provider", async () => {
    const store = await openMemoryStore();
    store.saveHtf("XAUUSD", "twelvedata", "H1", [htfCandle(1 * H1, 4000)]);
    store.saveHtf("XAUUSD", "alltick", "H1", [htfCandle(1 * H1, 4001)]);
    expect(store.getHtf("XAUUSD", "twelvedata", "H1", 0, 10 * H1)[0]?.c).toBe(4000.5);
    expect(store.getHtf("XAUUSD", "alltick", "H1", 0, 10 * H1)[0]?.c).toBe(4001.5);
    expect(store.saveHtf("XAUUSD", "twelvedata", "H1", [htfCandle(1 * H1, 4002)])).toBe(1);
    expect(store.getHtf("XAUUSD", "twelvedata", "H1", 0, 10 * H1)[0]?.c).toBe(4002.5);
    // Persist gop tu M1 (IGNORE): khong de nen provider that; chi them bucket moi.
    expect(
      store.saveHtfIfAbsent("XAUUSD", "twelvedata", "H1", [
        htfCandle(1 * H1, 4999),
        htfCandle(2 * H1, 4003),
      ]),
    ).toBe(1);
    expect(store.getHtf("XAUUSD", "twelvedata", "H1", 0, 10 * H1).map((c) => c.c)).toEqual([
      4002.5, 4003.5,
    ]);
  });

  it("chi luu nen dong, khong missing; volume_kind doc lai dung (ke ca 'none')", async () => {
    const store = await openMemoryStore();
    expect(
      store.saveHtf("XAUUSD", "twelvedata", "H1", [
        htfCandle(1 * H1, 4000),
        { ...htfCandle(2 * H1, 4001), closed: false },
        { ...htfCandle(3 * H1, 4002), missing: true },
        { ...htfCandle(4 * H1, 4003), volumeKind: "none" },
      ]),
    ).toBe(2);
    expect(store.countHtf("XAUUSD", "twelvedata", "H1")).toBe(2);
    expect(store.getHtf("XAUUSD", "twelvedata", "H1", 0, 10 * H1)[1]?.volumeKind).toBe("none");
  });

  it("pruneHtf theo tung khung dung han; clearHtf xoa dung pham vi", async () => {
    const store = await openMemoryStore();
    store.saveHtf("XAUUSD", "twelvedata", "H1", [
      htfCandle(1 * H1, 4000),
      htfCandle(100 * H1, 4100),
    ]);
    store.saveHtf("XAUUSD", "twelvedata", "H4", [htfCandle(1 * H1, 4000)]);
    expect(store.pruneHtf("H1", 50 * H1)).toBe(1);
    expect(store.countHtf("XAUUSD", "twelvedata", "H1")).toBe(1);
    expect(store.countHtf("XAUUSD", "twelvedata", "H4")).toBe(1);
    store.clearHtf("XAUUSD", "twelvedata", "H1");
    expect(store.countHtf("XAUUSD", "twelvedata", "H1")).toBe(0);
    expect(store.countHtf("XAUUSD", "twelvedata", "H4")).toBe(1);
  });

  it("ensureHtfSchema thuc thi dung DDL migration (khong copy lech)", async () => {
    const sqlJs = await sqlJsPromise;
    const viaMigration = createSqlJsDb(sqlJs);
    migrateToLatest(viaMigration);
    const viaStore = createSqlJsDb(sqlJs);
    ensureHtfSchema(viaStore);
    const columns = (db: ReturnType<typeof createSqlJsDb>): string[] =>
      db
        .all(`PRAGMA table_info(candles_htf)`)
        .map((r) => `${String(r["name"])}:${String(r["type"])}:${String(r["pk"])}`);
    expect(columns(viaStore)).toEqual(columns(viaMigration));
    expect(normalizeDdl(CANDLES_HTF_SCHEMA)).toContain("CHECK (tf IN ('H1', 'H4', 'D1'))");
    viaMigration.close();
    viaStore.close();
  });

  it("adapter SqlJsHtfStore chuyen tiep dung interface HtfCandleStore", async () => {
    const store = await openMemoryStore();
    const htf = new SqlJsHtfStore(store);
    expect(htf.save("XAUUSD", "twelvedata", "H1", [htfCandle(1 * H1, 4000)])).toBe(1);
    expect(htf.get("XAUUSD", "twelvedata", "H1", 0, 10 * H1)).toHaveLength(1);
    expect(htf.latest("XAUUSD", "twelvedata", "H1")?.c).toBe(4000.5);
    expect(htf.count("XAUUSD", "twelvedata", "H1")).toBe(1);
    expect(htf.saveIfAbsent("XAUUSD", "twelvedata", "H1", [htfCandle(1 * H1, 4999)])).toBe(0);
    expect(htf.prune("H1", 2 * H1)).toBe(1);
    expect(htf.count("XAUUSD", "twelvedata", "H1")).toBe(0);
    htf.save("XAUUSD", "twelvedata", "H1", [htfCandle(1 * H1, 4000)]);
    htf.clear("XAUUSD", "twelvedata", "H1");
    expect(htf.count("XAUUSD", "twelvedata", "H1")).toBe(0);
  });
});

describe("SqlJsCandleStore — contract_specs (V11-1b §7.3)", () => {
  it("save/get/list CRUD + ghi de theo symbol", async () => {
    const store = await openMemoryStore();
    expect(store.getContractSpec("XAUUSD")).toBeNull();
    expect(store.listContractSpecs()).toEqual([]);
    store.saveContractSpec(spec("XAUUSD"));
    store.saveContractSpec(spec("BTCUSDT", { quoteCurrency: "USDT", brokerSymbol: "BTCUSDT" }));
    expect(store.getContractSpec("XAUUSD")?.brokerSymbol).toBe("GOLD");
    expect(store.listContractSpecs().map((s) => s.symbol)).toEqual(["BTCUSDT", "XAUUSD"]);
    store.saveContractSpec(spec("XAUUSD", { tickSize: 0.02 }));
    expect(store.getContractSpec("XAUUSD")?.tickSize).toBe(0.02);
    expect(store.listContractSpecs()).toHaveLength(2);
  });

  it("anh xa source TS <-> DB (§1.3): manual->user, broker->provider; doc lai dung", async () => {
    expect(toDbContractSource("manual")).toBe("user");
    expect(toDbContractSource("broker")).toBe("provider");
    expect(toDbContractSource("provider")).toBe("provider");
    expect(toDbContractSource("preset")).toBe("preset");
    expect(fromDbContractSource("user")).toBe("manual");
    expect(fromDbContractSource("provider")).toBe("provider");
    expect(fromDbContractSource("preset")).toBe("preset");
    const store = await openMemoryStore();
    store.saveContractSpec(spec("XAUUSD", { source: "manual" }));
    store.saveContractSpec(spec("XAGUSD", { source: "broker", brokerSymbol: "SILVER" }));
    store.saveContractSpec(spec("BTCUSDT", { source: "preset", verifiedByUser: false }));
    expect(store.getContractSpec("XAUUSD")?.source).toBe("manual");
    expect(store.getContractSpec("XAGUSD")?.source).toBe("provider");
    const btc = store.getContractSpec("BTCUSDT");
    expect(btc?.source).toBe("preset");
    expect(btc?.verifiedByUser).toBe(false);
  });

  it("spec khong hop le thi throw, khong ghi; ensure DDL khop migration", async () => {
    const store = await openMemoryStore();
    const bad = { ...spec("XAUUSD"), tickSize: 0 };
    expect(() => store.saveContractSpec(bad)).toThrow();
    expect(store.getContractSpec("XAUUSD")).toBeNull();
    const sqlJs = await sqlJsPromise;
    const viaMigration = createSqlJsDb(sqlJs);
    migrateToLatest(viaMigration);
    const viaStore = createSqlJsDb(sqlJs);
    ensureContractSpecsSchema(viaStore);
    const columns = (db: ReturnType<typeof createSqlJsDb>): string[] =>
      db
        .all(`PRAGMA table_info(contract_specs)`)
        .map((r) => `${String(r["name"])}:${String(r["type"])}:${String(r["pk"])}`);
    expect(columns(viaStore)).toEqual(columns(viaMigration));
    expect(normalizeDdl(CONTRACT_SPECS_SCHEMA)).toContain(
      "CHECK (source IN ('user', 'provider', 'preset'))",
    );
    viaMigration.close();
    viaStore.close();
  });

  it("adapter SqlJsContractSpecStore chuyen tiep dung interface", async () => {
    const store = await openMemoryStore();
    const specs = new SqlJsContractSpecStore(store);
    expect(specs.get("XAUUSD")).toBeNull();
    specs.save(spec("XAUUSD"));
    expect(specs.get("XAUUSD")?.quoteCurrency).toBe("USD");
    expect(specs.list()).toHaveLength(1);
  });
});
