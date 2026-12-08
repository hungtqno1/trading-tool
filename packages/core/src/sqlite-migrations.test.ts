import { describe, expect, it } from "vitest";
import { createSqlJsDb, loadSqlJs, type SqlJsDb } from "./sqlite-db.js";
import { ensureCandlesSchema } from "./sqlite-candle-store.js";
import {
  G1_SCHEMA_VERSION,
  G1_TABLES,
  LATEST_SCHEMA_VERSION,
  V2_SCHEMA_VERSION,
  V2_TABLES,
  V3_SCHEMA_VERSION,
  V3_TABLES,
  V4_SCHEMA_VERSION,
  V4_TABLES,
  V5_SCHEMA_VERSION,
  V5_TABLES,
  V6_SCHEMA_VERSION,
  V6_TABLES,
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
  it("DB moi co version 0; migrateToLatest len version 6, ap dung dung 6 migration", async () => {
    const db = await openDb();
    expect(LATEST_SCHEMA_VERSION).toBe(6);
    expect(G1_SCHEMA_VERSION).toBe(1);
    expect(V2_SCHEMA_VERSION).toBe(2);
    expect(V3_SCHEMA_VERSION).toBe(3);
    expect(V4_SCHEMA_VERSION).toBe(4);
    expect(V5_SCHEMA_VERSION).toBe(5);
    expect(V6_SCHEMA_VERSION).toBe(6);
    expect(getSchemaVersion(db)).toBe(0);
    const result = migrateToLatest(db);
    expect(result).toEqual({
      fromVersion: 0,
      toVersion: 6,
      applied: [
        "v11-0-g1-tables",
        "v11-1b-htf-contract-specs",
        "v11-3-credit-usage-daily",
        "hotfix-diagnostic-events",
        "v11-4b-risk-accounts",
        "tpo-tp3-plan-hit-events",
      ],
    });
    expect(getSchemaVersion(db)).toBe(6);
  });

  it("du 14 bang G1+V2+V3+V4+V5+V6, dung cot chinh theo §G1 + V11-1b §1 + V11-3 §3.2 + hotfix §5.2 + V11-4b §6 + TPO §3.3", async () => {
    const db = await openDb();
    migrateToLatest(db);
    expect(tableNames(db)).toEqual(
      [...G1_TABLES, ...V2_TABLES, ...V3_TABLES, ...V4_TABLES, ...V5_TABLES, ...V6_TABLES].sort(),
    );
    expect(tableColumns(db, "credit_usage_daily")).toEqual(["provider", "day", "used"]);
    expect(tableColumns(db, "diagnostic_events")).toEqual(["id", "ts", "kind", "detail"]);
    expect(tableColumns(db, "risk_accounts")).toEqual([
      "source",
      "capital_usd",
      "peak_equity_usd",
      "updated_at",
    ]);
    expect(tableColumns(db, "risk_config_log")).toEqual([
      "id",
      "ts",
      "kind",
      "old_value",
      "new_value",
      "note",
    ]);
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
      // TPO v6: ALTER TABLE ADD COLUMN them cot o cuoi bang.
      "tp3",
    ]);
    // TPO v6 §3.3: bang plan_hit_events.
    expect(tableColumns(db, "plan_hit_events")).toEqual([
      "id",
      "plan_id",
      "decision_id",
      "symbol",
      "timeframe",
      "level",
      "hit_candle_ts",
      "hit_price",
      "ambiguous",
      "created_at",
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

  it("du index theo thiet ke §1.4 + V11-1b §1.2", async () => {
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
      "idx_candles_htf_symbol_tf_ts",
      "idx_plan_hit_events_plan",
      "idx_plan_hit_events_symbol_tf",
    ]) {
      expect(indexes).toContain(name);
    }
  });

  it("khong cot nao chua key/secret/token/password (quy tac 9)", async () => {
    const db = await openDb();
    migrateToLatest(db);
    for (const table of [
      ...G1_TABLES,
      ...V2_TABLES,
      ...V3_TABLES,
      ...V4_TABLES,
      ...V5_TABLES,
      ...V6_TABLES,
    ]) {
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
    expect(second).toEqual({ fromVersion: 6, toVersion: 6, applied: [] });
    expect(getSchemaVersion(db)).toBe(6);
    expect(db.scalar("SELECT COUNT(*) FROM strategy_configs")).toBe(1);
    expect(tableNames(db)).toEqual(
      [...G1_TABLES, ...V2_TABLES, ...V3_TABLES, ...V4_TABLES, ...V5_TABLES, ...V6_TABLES].sort(),
    );
  });

  it("len/xuong/len lai: down ve 0 go 14 bang, up lai ve dung trang thai", async () => {
    const db = await openDb();
    migrateToLatest(db);
    const down = migrateToVersion(db, 0);
    expect(down).toEqual({
      fromVersion: 6,
      toVersion: 0,
      applied: [
        "tpo-tp3-plan-hit-events",
        "v11-4b-risk-accounts",
        "hotfix-diagnostic-events",
        "v11-3-credit-usage-daily",
        "v11-1b-htf-contract-specs",
        "v11-0-g1-tables",
      ],
    });
    expect(getSchemaVersion(db)).toBe(0);
    expect(tableNames(db)).toEqual([]);
    const up = migrateToLatest(db);
    expect(up).toEqual({
      fromVersion: 0,
      toVersion: 6,
      applied: [
        "v11-0-g1-tables",
        "v11-1b-htf-contract-specs",
        "v11-3-credit-usage-daily",
        "hotfix-diagnostic-events",
        "v11-4b-risk-accounts",
        "tpo-tp3-plan-hit-events",
      ],
    });
    expect(getSchemaVersion(db)).toBe(6);
    expect(tableNames(db)).toEqual(
      [...G1_TABLES, ...V2_TABLES, ...V3_TABLES, ...V4_TABLES, ...V5_TABLES, ...V6_TABLES].sort(),
    );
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
    expect(getSchemaVersion(db)).toBe(6);
  });

  it("version dich khong hop le thi nem loi (am, vuot LATEST, khong nguyen)", async () => {
    const db = await openDb();
    expect(() => migrateToVersion(db, -1)).toThrow();
    expect(() => migrateToVersion(db, 7)).toThrow();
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

describe("sqlite-migrations — V11-1b V2 (SQLite that)", () => {
  it("cot bang candles_htf + contract_specs dung §1.2–§1.3", async () => {
    const db = await openDb();
    migrateToLatest(db);
    expect(tableColumns(db, "candles_htf")).toEqual([
      "symbol",
      "provider",
      "tf",
      "ts",
      "o",
      "h",
      "l",
      "c",
      "v",
      "volume_kind",
      "closed",
    ]);
    expect(tableColumns(db, "contract_specs")).toEqual([
      "symbol",
      "broker_label",
      "contract_size",
      "tick_size",
      "tick_value",
      "quote_currency",
      "account_currency",
      "min_lot",
      "lot_step",
      "max_lot",
      "source",
      "verified_by_user",
      "updated_at",
    ]);
  });

  it("CHECK tf chi nhan H1/H4/D1; source chi nhan user/provider/preset", async () => {
    const db = await openDb();
    migrateToLatest(db);
    expect(() =>
      db.run(
        "INSERT INTO candles_htf (symbol, provider, tf, ts, o, h, l, c, v) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        ["XAUUSD", "twelvedata", "M30", 1_700_000_000_000, 4000, 4001, 3999, 4000.5, 0],
      ),
    ).toThrow();
    expect(() =>
      db.run(
        "INSERT INTO contract_specs (symbol, broker_label, contract_size, tick_size, tick_value, quote_currency, account_currency, min_lot, lot_step, max_lot, source, verified_by_user, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          "XAUUSD",
          "GOLD",
          100,
          0.01,
          1,
          "USD",
          "USD",
          0.01,
          0.01,
          100,
          "manual",
          0,
          1_700_000_000_000,
        ],
      ),
    ).toThrow();
  });

  it("down 5 -> 1 chi mat 5 bang moi; 7 bang G1 + du lieu cu con nguyen", async () => {
    const db = await openDb();
    ensureCandlesSchema(db);
    db.run("INSERT INTO candles_m1 (symbol, ts, o, h, l, c, v) VALUES (?, ?, ?, ?, ?, ?, ?)", [
      "XAUUSD",
      1_700_000_000_000,
      4000,
      4001,
      3999,
      4000.5,
      10,
    ]);
    migrateToLatest(db);
    db.run(
      "INSERT INTO candles_htf (symbol, provider, tf, ts, o, h, l, c, v) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      ["XAUUSD", "twelvedata", "H1", 1_700_000_000_000, 4000, 4001, 3999, 4000.5, 0],
    );
    const down = migrateToVersion(db, 1);
    expect(down).toEqual({
      fromVersion: 6,
      toVersion: 1,
      applied: [
        "tpo-tp3-plan-hit-events",
        "v11-4b-risk-accounts",
        "hotfix-diagnostic-events",
        "v11-3-credit-usage-daily",
        "v11-1b-htf-contract-specs",
      ],
    });
    expect(getSchemaVersion(db)).toBe(1);
    expect(tableNames(db)).toEqual([...G1_TABLES, "candles_m1"].sort());
    expect(db.scalar("SELECT COUNT(*) FROM candles_m1")).toBe(1);
    expect(db.scalar("SELECT c FROM candles_m1 WHERE ts = 1700000000000")).toBe(4000.5);
  });

  it("DB mo phong v0.1.0 (user_version 0, chi co candles_m1 + alert_events): migrate xong version 6, du lieu M1 cu con nguyen", async () => {
    const db = await openDb();
    // Mo phong DB v0.1.0: bang duoc tao rai rac bang CREATE TABLE IF NOT
    // EXISTS, KHONG qua migration nen user_version van 0.
    ensureCandlesSchema(db);
    db.exec(ALERT_EVENTS_DDL);
    expect(getSchemaVersion(db)).toBe(0);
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

    const result = migrateToLatest(db);

    expect(result).toEqual({
      fromVersion: 0,
      toVersion: 6,
      applied: [
        "v11-0-g1-tables",
        "v11-1b-htf-contract-specs",
        "v11-3-credit-usage-daily",
        "hotfix-diagnostic-events",
        "v11-4b-risk-accounts",
        "tpo-tp3-plan-hit-events",
      ],
    });
    expect(getSchemaVersion(db)).toBe(6);
    expect(tableNames(db)).toEqual(
      [
        ...G1_TABLES,
        ...V2_TABLES,
        ...V3_TABLES,
        ...V4_TABLES,
        ...V5_TABLES,
        ...V6_TABLES,
        "candles_m1",
        "alert_events",
      ].sort(),
    );
    expect(db.scalar("SELECT COUNT(*) FROM candles_m1")).toBe(2);
    expect(db.scalar("SELECT c FROM candles_m1 WHERE ts = 1700000060000")).toBe(4001.5);
    expect(db.scalar("SELECT COUNT(*) FROM alert_events")).toBe(1);
  });

  it("len tung nac: 0 -> 1 chi co 7 bang G1; 1 -> 2 them dung 2 bang V2; 2 -> 3 them dung bang V3; 3 -> 4 them dung bang V4; 4 -> 5 them dung 2 bang V5; 5 -> 6 them cot tp3 + bang V6", async () => {
    const db = await openDb();
    const first = migrateToVersion(db, 1);
    expect(first).toEqual({ fromVersion: 0, toVersion: 1, applied: ["v11-0-g1-tables"] });
    expect(tableNames(db)).toEqual([...G1_TABLES].sort());
    const second = migrateToVersion(db, 2);
    expect(second).toEqual({
      fromVersion: 1,
      toVersion: 2,
      applied: ["v11-1b-htf-contract-specs"],
    });
    expect(tableNames(db)).toEqual([...G1_TABLES, ...V2_TABLES].sort());
    const third = migrateToVersion(db, 3);
    expect(third).toEqual({
      fromVersion: 2,
      toVersion: 3,
      applied: ["v11-3-credit-usage-daily"],
    });
    expect(tableNames(db)).toEqual([...G1_TABLES, ...V2_TABLES, ...V3_TABLES].sort());
    const fourth = migrateToVersion(db, 4);
    expect(fourth).toEqual({
      fromVersion: 3,
      toVersion: 4,
      applied: ["hotfix-diagnostic-events"],
    });
    expect(tableNames(db)).toEqual([...G1_TABLES, ...V2_TABLES, ...V3_TABLES, ...V4_TABLES].sort());
    const fifth = migrateToVersion(db, 5);
    expect(fifth).toEqual({
      fromVersion: 4,
      toVersion: 5,
      applied: ["v11-4b-risk-accounts"],
    });
    expect(tableNames(db)).toEqual(
      [...G1_TABLES, ...V2_TABLES, ...V3_TABLES, ...V4_TABLES, ...V5_TABLES].sort(),
    );
    const sixth = migrateToVersion(db, 6);
    expect(sixth).toEqual({
      fromVersion: 5,
      toVersion: 6,
      applied: ["tpo-tp3-plan-hit-events"],
    });
    expect(tableNames(db)).toEqual(
      [...G1_TABLES, ...V2_TABLES, ...V3_TABLES, ...V4_TABLES, ...V5_TABLES, ...V6_TABLES].sort(),
    );
    expect(tableColumns(db, "trade_plans")).toContain("tp3");
  });

  it("TPO v6 tang cap: DB o v5 co plan cu -> len v6 giu plan, tp3 = NULL; down ve 5 go bang hit + cot tp3", async () => {
    const db = await openDb();
    migrateToVersion(db, 5);
    // Ghi 1 plan cu (khong co tp3) o v5 — dung cot hien co.
    db.run(
      `INSERT INTO trade_plans
       (id, decision_id, entry_json, sl, tp1, tp2, rr, risk_amount, size, expiry, assumptions_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        "plan-old-1",
        "dec-old-1",
        JSON.stringify({ price: 3650, side: "BUY", invalidation: 3640, strategyVersion: "v1.2.0" }),
        3635,
        3670,
        3690,
        1.3,
        50,
        0.1,
        1_700_000_360_000,
        JSON.stringify({
          spreadUsd: 0.3,
          slippageUsd: 0,
          feeUsd: 0,
          method: "zone",
          spreadNote: null,
        }),
      ],
    );
    const up = migrateToVersion(db, 6);
    expect(up).toEqual({ fromVersion: 5, toVersion: 6, applied: ["tpo-tp3-plan-hit-events"] });
    expect(db.scalar("SELECT tp3 FROM trade_plans WHERE id = 'plan-old-1'")).toBeNull();
    expect(db.scalar("SELECT tp1 FROM trade_plans WHERE id = 'plan-old-1'")).toBe(3670);
    // Down ve 5: bang plan_hit_events bien mat, cot tp3 bien mat, plan cu con nguyen.
    const down = migrateToVersion(db, 5);
    expect(down).toEqual({ fromVersion: 6, toVersion: 5, applied: ["tpo-tp3-plan-hit-events"] });
    expect(getSchemaVersion(db)).toBe(5);
    expect(tableNames(db)).not.toContain("plan_hit_events");
    expect(tableColumns(db, "trade_plans")).not.toContain("tp3");
    expect(db.scalar("SELECT tp1 FROM trade_plans WHERE id = 'plan-old-1'")).toBe(3670);
  });
});

describe("sqlite-migrations — V11-3 V3 credit_usage_daily (SQLite that)", () => {
  it("khoa chinh (provider, day); INSERT trung khoa nem loi", async () => {
    const db = await openDb();
    migrateToLatest(db);
    db.run("INSERT INTO credit_usage_daily (provider, day, used) VALUES (?, ?, ?)", [
      "twelvedata",
      "2026-12-02",
      42,
    ]);
    expect(() =>
      db.run("INSERT INTO credit_usage_daily (provider, day, used) VALUES (?, ?, ?)", [
        "twelvedata",
        "2026-12-02",
        43,
      ]),
    ).toThrow();
    // INSERT OR REPLACE (duong ghi cua SqlJsCandleStore) cap nhat dung dong.
    db.run("INSERT OR REPLACE INTO credit_usage_daily (provider, day, used) VALUES (?, ?, ?)", [
      "twelvedata",
      "2026-12-02",
      43,
    ]);
    expect(
      db.scalar(
        "SELECT used FROM credit_usage_daily WHERE provider = 'twelvedata' AND day = '2026-12-02'",
      ),
    ).toBe(43);
    expect(db.scalar("SELECT COUNT(*) FROM credit_usage_daily")).toBe(1);
  });

  it("down 6 -> 2 chi mat bang credit_usage_daily + diagnostic_events + 2 bang V5 + bang V6; 9 bang cu + du lieu con nguyen", async () => {
    const db = await openDb();
    ensureCandlesSchema(db);
    db.run("INSERT INTO candles_m1 (symbol, ts, o, h, l, c, v) VALUES (?, ?, ?, ?, ?, ?, ?)", [
      "XAUUSD",
      1_700_000_000_000,
      4000,
      4001,
      3999,
      4000.5,
      10,
    ]);
    migrateToLatest(db);
    db.run("INSERT INTO credit_usage_daily (provider, day, used) VALUES (?, ?, ?)", [
      "twelvedata",
      "2026-12-02",
      42,
    ]);
    const down = migrateToVersion(db, 2);
    expect(down).toEqual({
      fromVersion: 6,
      toVersion: 2,
      applied: [
        "tpo-tp3-plan-hit-events",
        "v11-4b-risk-accounts",
        "hotfix-diagnostic-events",
        "v11-3-credit-usage-daily",
      ],
    });
    expect(getSchemaVersion(db)).toBe(2);
    expect(tableNames(db)).toEqual([...G1_TABLES, ...V2_TABLES, "candles_m1"].sort());
    expect(db.scalar("SELECT COUNT(*) FROM candles_m1")).toBe(1);
  });
});
