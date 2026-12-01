import { describe, expect, it } from "vitest";
import { createSqlJsDb, loadSqlJs, type SqlJsDb } from "./sqlite-db.js";
import { ensureCandlesSchema } from "./sqlite-candle-store.js";
import {
  G1_SCHEMA_VERSION,
  G1_TABLES,
  LATEST_SCHEMA_VERSION,
  getSchemaVersion,
  migrateToLatest,
  migrateToVersion,
} from "./index.js";

/**
 * Test migration chay tren SQLite THAT (sql.js, khong mock DB).
 * Bang cu duoc seed: candles_m1 (DDL that qua ensureCandlesSchema),
 * alert_events (ban sao DDL that tu packages/alerts/src/sqlite-log.ts
 * ALERT_EVENTS_SCHEMA — core khong duoc phu thuoc alerts nen khong
 * import truc tiep), va 1 bang legacy tuy y mo phong du lieu cu.
 * Luu y: GD7 khong co bang SQLite nao (audit GD7 khong persist —
 * da kiem bang grep CREATE TABLE tren main), nen M-05 seed 2 bang
 * that hien co + 1 bang legacy.
 */
const ALERT_EVENTS_DDL = `
CREATE TABLE IF NOT EXISTS alert_events (
  id TEXT PRIMARY KEY,
  rule_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  bar_ts INTEGER NOT NULL,
  fired_at INTEGER NOT NULL,
  price REAL NOT NULL,
  symbol TEXT,
  side TEXT,
  timeframe TEXT,
  note TEXT,
  payload_json TEXT,
  delivered_channels TEXT NOT NULL DEFAULT '[]'
);
`;

const sqlJsPromise = loadSqlJs();

async function openDb(): Promise<SqlJsDb> {
  const sqlJs = await sqlJsPromise;
  return createSqlJsDb(sqlJs);
}

function tableNames(db: SqlJsDb): string[] {
  return db
    .all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .map((r) => String(r["name"] ?? ""))
    .sort();
}

function tableColumns(db: SqlJsDb, table: string): string[] {
  return db.all(`PRAGMA table_info(${table})`).map((r) => String(r["name"] ?? ""));
}

function indexNames(db: SqlJsDb): string[] {
  return db
    .all("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%'")
    .map((r) => String(r["name"] ?? ""))
    .sort();
}

describe("sqlite-migrations — V11-0 G1 (SQLite that)", () => {
  it("DB moi co version 0; migrateToLatest len version 1, ap dung dung 1 migration", async () => {
    const db = await openDb();
    expect(LATEST_SCHEMA_VERSION).toBe(1);
    expect(G1_SCHEMA_VERSION).toBe(1);
    expect(getSchemaVersion(db)).toBe(0);
    const result = migrateToLatest(db);
    expect(result).toEqual({ fromVersion: 0, toVersion: 1, applied: ["v11-0-g1-tables"] });
    expect(getSchemaVersion(db)).toBe(1);
  });

  it("du 7 bang G1, dung cot chinh theo §G1", async () => {
    const db = await openDb();
    migrateToLatest(db);
    expect(tableNames(db)).toEqual([...G1_TABLES].sort());
    expect(tableColumns(db, "market_snapshots")).toEqual([
      "id",
      "symbol",
      "provider",
      "timeframe",
      "ts",
      "bid",
      "ask",
      "last",
      "spread",
      "data_age_ms",
      "quality_flags",
    ]);
    expect(tableColumns(db, "strategy_configs")).toEqual([
      "id",
      "version",
      "name",
      "weights_json",
      "thresholds_json",
      "enabled",
      "created_at",
    ]);
    expect(tableColumns(db, "decision_events")).toEqual([
      "id",
      "symbol",
      "timeframe",
      "ts",
      "decision",
      "buy_score",
      "sell_score",
      "regime",
      "reasons_json",
      "strategy_version",
      "data_snapshot_id",
    ]);
    expect(tableColumns(db, "trade_plans")).toEqual([
      "id",
      "decision_id",
      "entry_json",
      "sl",
      "tp1",
      "tp2",
      "rr",
      "risk_amount",
      "size",
      "expiry",
      "assumptions_json",
    ]);
    expect(tableColumns(db, "paper_trades")).toEqual([
      "id",
      "plan_id",
      "symbol",
      "ts",
      "entry_fill",
      "exit_fill",
      "qty",
      "fees",
      "slippage",
      "net_pnl",
      "r_multiple",
      "status",
    ]);
    expect(tableColumns(db, "journal_notes")).toEqual([
      "id",
      "paper_trade_id",
      "note",
      "tags_json",
      "created_at",
    ]);
    expect(tableColumns(db, "backtest_runs")).toEqual([
      "id",
      "strategy_version",
      "symbol",
      "timeframe",
      "period",
      "data_source",
      "costs_json",
      "metrics_json",
      "created_at",
    ]);
  });

  it("du index theo thiet ke §1.4", async () => {
    const db = await openDb();
    migrateToLatest(db);
    const indexes = indexNames(db);
    for (const name of [
      "idx_market_snapshots_symbol_ts",
      "idx_decision_events_symbol_ts",
      "idx_trade_plans_decision_id",
      "idx_paper_trades_symbol_ts",
      "idx_journal_notes_paper_trade_id",
      "idx_backtest_runs_strategy_created",
    ]) {
      expect(indexes).toContain(name);
    }
  });

  it("khong cot nao chua key/secret/token/password (quy tac 9)", async () => {
    const db = await openDb();
    migrateToLatest(db);
    for (const table of G1_TABLES) {
      for (const col of tableColumns(db, table)) {
        expect(col.toLowerCase()).not.toMatch(/key|secret|token|password/);
      }
    }
  });

  it("idempotent: chay lai lan 2 la no-op, khong loi, khong trung bang/dong", async () => {
    const db = await openDb();
    migrateToLatest(db);
    db.run(
      "INSERT INTO strategy_configs (id, version, name, weights_json, thresholds_json, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [
        "cfg-1",
        "v11.1.0",
        "Mac dinh v1.1",
        '{"trend":25,"momentum":20,"volume":15,"structure":15,"volatility":10,"mtf":10,"dataQuality":5}',
        '{"buyMin":75,"sellMin":75,"minDiff":15,"rrMin":1.5}',
        1,
        1_700_000_000_000,
      ],
    );
    const second = migrateToLatest(db);
    expect(second).toEqual({ fromVersion: 1, toVersion: 1, applied: [] });
    expect(getSchemaVersion(db)).toBe(1);
    expect(db.scalar("SELECT COUNT(*) FROM strategy_configs")).toBe(1);
    expect(tableNames(db)).toEqual([...G1_TABLES].sort());
  });

  it("len/xuong/len lai: down ve 0 go 7 bang, up lai ve dung trang thai", async () => {
    const db = await openDb();
    migrateToLatest(db);
    const down = migrateToVersion(db, 0);
    expect(down).toEqual({ fromVersion: 1, toVersion: 0, applied: ["v11-0-g1-tables"] });
    expect(getSchemaVersion(db)).toBe(0);
    expect(tableNames(db)).toEqual([]);
    const up = migrateToLatest(db);
    expect(up).toEqual({ fromVersion: 0, toVersion: 1, applied: ["v11-0-g1-tables"] });
    expect(getSchemaVersion(db)).toBe(1);
    expect(tableNames(db)).toEqual([...G1_TABLES].sort());
  });

  it("khong mat du lieu cu: nen M1 + alert_events + bang legacy con nguyen sau migrate", async () => {
    const db = await openDb();
    ensureCandlesSchema(db);
    db.exec(ALERT_EVENTS_DDL);
    db.exec("CREATE TABLE legacy_notes (id TEXT PRIMARY KEY, note TEXT NOT NULL)");
    db.run("INSERT INTO candles_m1 (symbol, ts, o, h, l, c, v) VALUES (?, ?, ?, ?, ?, ?, ?)", [
      "XAUUSD",
      1_700_000_000_000,
      4000,
      4001,
      3999,
      4000.5,
      10,
    ]);
    db.run("INSERT INTO candles_m1 (symbol, ts, o, h, l, c, v) VALUES (?, ?, ?, ?, ?, ?, ?)", [
      "XAUUSD",
      1_700_000_060_000,
      4001,
      4002,
      4000,
      4001.5,
      12,
    ]);
    db.run(
      "INSERT INTO alert_events (id, rule_id, stage, bar_ts, fired_at, price) VALUES (?, ?, ?, ?, ?, ?)",
      ["evt-1", "rule-1", "CONFIRM", 1_700_000_000_000, 1_700_000_000_100, 4000.5],
    );
    db.run("INSERT INTO legacy_notes (id, note) VALUES (?, ?)", ["n-1", "ghi chu cu"]);

    migrateToLatest(db);

    expect(db.scalar("SELECT COUNT(*) FROM candles_m1")).toBe(2);
    expect(db.scalar("SELECT c FROM candles_m1 WHERE ts = 1700000000000")).toBe(4000.5);
    expect(db.scalar("SELECT COUNT(*) FROM alert_events")).toBe(1);
    expect(db.scalar("SELECT price FROM alert_events WHERE id = 'evt-1'")).toBe(4000.5);
    expect(db.scalar("SELECT note FROM legacy_notes WHERE id = 'n-1'")).toBe("ghi chu cu");
    expect(getSchemaVersion(db)).toBe(1);
  });

  it("version dich khong hop le thi nem loi (am, vuot LATEST, khong nguyen)", async () => {
    const db = await openDb();
    expect(() => migrateToVersion(db, -1)).toThrow();
    expect(() => migrateToVersion(db, 2)).toThrow();
    expect(() => migrateToVersion(db, 1.5)).toThrow();
    expect(getSchemaVersion(db)).toBe(0);
  });

  it("DB o version cao hon code biet thi tu choi migration (fail-safe)", async () => {
    const db = await openDb();
    db.exec("PRAGMA user_version = 99");
    expect(getSchemaVersion(db)).toBe(99);
    expect(() => migrateToLatest(db)).toThrow(/cao hon/);
    expect(() => migrateToVersion(db, 0)).toThrow(/cao hon/);
    expect(tableNames(db)).toEqual([]);
  });
});
