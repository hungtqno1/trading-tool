import type { SqlJsDb } from "./sqlite-db.js";

/**
 * Migration SQLite theo version — V11-0 (thiet ke R3 §1.4, doc v1.1 §G1)
 * + V11-1b (thiet ke R3 V11-1b §1: 2 bang candles_htf + contract_specs).
 *
 * Co che: 1 so version duy nhat cho toan bo file DB, luu o
 * `PRAGMA user_version`. Moi migration co so version tang dan,
 * cau up (len) va cau down (ve version truoc). Chay lai khi da o
 * version moi nhat la no-op (idempotent). Migration chi TAO BANG
 * MOI — khong sua/xoa bang cu, khong dong vao du lieu cu
 * (candles_m1, alert_events).
 *
 * PHOI HOP VERSION VOI GD8 (ADR-0035 §3 — bat buoc, R7 M-06):
 * GD8 (nhanh v2-gd8-paper-execution, commit c050be7) KHONG dung
 * he version nao: cac bang GD8 (execution_intents, positions,
 * journal_trades, risk_policies, kill_switch_state, risk_events,
 * order_events) duoc tao bang `CREATE TABLE IF NOT EXISTS` truc
 * tiep trong packages/execution/src/execution-log.ts, khong doc
 * khong ghi `PRAGMA user_version` (da kiem bang git grep tren
 * nhanh GD8). Main hien tai (afcc13c) cung khong co cho nao dung
 * user_version. Vi vay V11-0 lay user_version = 1 cho migration
 * G1 — khong the trung voi GD8 vi GD8 khong chiem so version nao.
 * Giai doan sau muon them migration phai tang so nay (2, 3, ...),
 * khong dung lai so 1, va ghi vao ADR.
 *
 * V11-1b (ADR-0041 §1.1): DB nguoi dung hien tai co user_version = 0
 * vi migrateToLatest CHUA BAO GIO duoc goi trong app truoc V11-1b
 * (bang v0.1.0 duoc tao bang CREATE TABLE IF NOT EXISTS rai rac,
 * khong qua migration). Khi openDesktopStorage() goi migrateToLatest
 * lan dau, G1 ap dung (tao 7 bang neu chua co — an toan vi
 * IF NOT EXISTS) roi toi V2. Du lieu M1 cu giu nguyen.
 *
 * KHONG luu API key/secret/token trong SQLite (quy tac 9, NFR-08):
 * khong cot nao trong 7 bang G1 + 2 bang V2 + 1 bang V3 chua key.
 *
 * V11-3 (ADR-0045 §3): them migration v3 — bang credit_usage_daily
 * (L-07/D-43). DB nguoi dung hien tai co user_version = 2 (sau
 * V11-1b); migrateToLatest len 3 chi them bang moi, giu nguyen
 * du lieu cu (M1, HTF, contract specs).
 *
 * Hotfix WS (ADR-0050 §5.2): them migration v4 — bang
 * diagnostic_events (ws-close / chart-refill / chart-cleared).
 * VA CHAM: thiet ke V11-4b (§11) da dang ky v4 cho risk_accounts
 * + risk_config_log — hotfix di truoc nen lay v4, V11-4b doi sang
 * v5 khi code (R3 da ghi chu vao file thiet ke V11-4b).
 *
 * V11-4b (ADR-0049 §6): migration v5 — bang risk_accounts
 * (source TEXT PK, capital_usd, peak_equity_usd, updated_at) +
 * risk_config_log (ghi lai moi lan doi risk_account_source hoac
 * gioi han — D-59). risk_config_log them cot id TEXT PRIMARY KEY
 * (thiet ke chi liet ke ts/kind/old_value/new_value/note — id
 * theo mau cac bang log khac: risk_events, order_events).
 *
 * TPO (ADR-0056 §3.3/§2): migration v6 — them cot tp3 vao
 * trade_plans (ke hoach cu giu NULL) + bang plan_hit_events
 * (append-only, 1 su kien / muc / ke hoach) + 2 index.
 */

/** Version schema moi nhat ma code nay biet (TPO: G1 + V2 + V3 + V4 + V5 + V6). */
export const LATEST_SCHEMA_VERSION = 6;

/** Version cua migration G1 (7 bang §G1). */
export const G1_SCHEMA_VERSION = 1;

/** Version cua migration V2 (2 bang V11-1b §1.2–§1.3). */
export const V2_SCHEMA_VERSION = 2;

/** Version cua migration V3 (1 bang V11-3 §3.2 — L-07). */
export const V3_SCHEMA_VERSION = 3;

/** Version cua migration V4 (1 bang hotfix WS §5.2 — diagnostic_events). */
export const V4_SCHEMA_VERSION = 4;

/** Version cua migration V5 (2 bang V11-4b §6 — risk_accounts + risk_config_log). */
export const V5_SCHEMA_VERSION = 5;

/** Version cua migration V6 (TPO §2/§3.3 — cot tp3 + bang plan_hit_events). */
export const V6_SCHEMA_VERSION = 6;

/** Ten 2 bang V2 — dung de kiem tra su ton tai sau migration (R7). */
export const V2_TABLES: readonly string[] = ["candles_htf", "contract_specs"];

/** Ten bang V3 — dung de kiem tra su ton tai sau migration (R7). */
export const V3_TABLES: readonly string[] = ["credit_usage_daily"];

/** Ten bang V4 — dung de kiem tra su ton tai sau migration (R7). */
export const V4_TABLES: readonly string[] = ["diagnostic_events"];

/** Ten 2 bang V5 — dung de kiem tra su ton tai sau migration (R7). */
export const V5_TABLES: readonly string[] = ["risk_accounts", "risk_config_log"];

/** Ten bang V6 — dung de kiem tra su ton tai sau migration (R7). */
export const V6_TABLES: readonly string[] = ["plan_hit_events"];

/** Ten 7 bang G1 — dung de kiem tra su ton tai sau migration (R7 M-01). */
export const G1_TABLES: readonly string[] = [
  "market_snapshots",
  "strategy_configs",
  "decision_events",
  "trade_plans",
  "paper_trades",
  "journal_notes",
  "backtest_runs",
];

export interface SchemaMigration {
  /** So version (tang dan, duy nhat). */
  version: number;
  /** Ten goi de doc (vd. "v11-0-g1-tables"). */
  name: string;
  /** DDL len version nay (chi tao bang/index moi — idempotent). */
  up: string;
  /** DDL ve version truoc (chi drop bang/index cua migration nay). */
  down: string;
}

/**
 * DDL bang decision_events (G1) — NGUON THAT DUY NHAT.
 * sqlite-candle-store.ts import hang nay cho ensureDecisionEventsSchema(),
 * KHONG copy DDL lan nua (thiet ke §1.4). G1_MIGRATION.up noi chuoi nay
 * (van ban SQL giong het DDL goc).
 */
export const DECISION_EVENTS_SCHEMA = `CREATE TABLE IF NOT EXISTS decision_events (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  ts INTEGER NOT NULL,
  decision TEXT NOT NULL,
  buy_score REAL NOT NULL,
  sell_score REAL NOT NULL,
  regime TEXT NOT NULL,
  reasons_json TEXT NOT NULL,
  strategy_version TEXT NOT NULL,
  data_snapshot_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_decision_events_symbol_ts ON decision_events (symbol, ts);
`;

/**
 * DDL bang trade_plans (G1) — NGUON THAT DUY NHAT (xem DECISION_EVENTS_SCHEMA).
 * Luu y: bang G1 khong co cot side/invalidation/strategyVersion — cac
 * truong nay duoc dong goi vao entry_json (JSON {price, side,
 * invalidation, strategyVersion}) o lop store (xem decision-events-store.ts).
 */
export const TRADE_PLANS_SCHEMA = `CREATE TABLE IF NOT EXISTS trade_plans (
  id TEXT PRIMARY KEY,
  decision_id TEXT NOT NULL,
  entry_json TEXT NOT NULL,
  sl REAL,
  tp1 REAL,
  tp2 REAL,
  rr REAL,
  risk_amount REAL,
  size REAL,
  expiry INTEGER,
  assumptions_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_trade_plans_decision_id ON trade_plans (decision_id);
`;

/**
 * Migration v1 — 7 bang G1 (doc v1.1 §G1, bang 10).
 *
 * 2 diem lam ro so voi doc goc (ghi vao ADR-0035 §4):
 * - market_snapshots them cot `id TEXT PRIMARY KEY`: thiet ke R3
 *   §1.2 yeu cau DecisionSnapshot.dataSnapshotId tro toi
 *   market_snapshots.id, trong khi bang §G1 khong liet ke cot id.
 * - backtest_runs khong co cot `ts`; index (strategy_version, ts)
 *   theo thiet ke §1.4 duoc hien thuc bang
 *   (strategy_version, created_at) — created_at la moc thoi gian
 *   cua lan chay.
 */
export const G1_MIGRATION: SchemaMigration = {
  version: 1,
  name: "v11-0-g1-tables",
  up: `
CREATE TABLE IF NOT EXISTS market_snapshots (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  provider TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  ts INTEGER NOT NULL,
  bid REAL,
  ask REAL,
  last REAL,
  spread REAL,
  data_age_ms INTEGER NOT NULL,
  quality_flags TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_market_snapshots_symbol_ts ON market_snapshots (symbol, ts);
CREATE TABLE IF NOT EXISTS strategy_configs (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  weights_json TEXT NOT NULL,
  thresholds_json TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
${DECISION_EVENTS_SCHEMA}${TRADE_PLANS_SCHEMA}CREATE TABLE IF NOT EXISTS paper_trades (
  id TEXT PRIMARY KEY,
  plan_id TEXT,
  symbol TEXT NOT NULL,
  ts INTEGER NOT NULL,
  entry_fill REAL,
  exit_fill REAL,
  qty REAL,
  fees REAL,
  slippage REAL,
  net_pnl REAL,
  r_multiple REAL,
  status TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_paper_trades_symbol_ts ON paper_trades (symbol, ts);
CREATE TABLE IF NOT EXISTS journal_notes (
  id TEXT PRIMARY KEY,
  paper_trade_id TEXT NOT NULL,
  note TEXT NOT NULL,
  tags_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_journal_notes_paper_trade_id ON journal_notes (paper_trade_id);
CREATE TABLE IF NOT EXISTS backtest_runs (
  id TEXT PRIMARY KEY,
  strategy_version TEXT NOT NULL,
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  period TEXT NOT NULL,
  data_source TEXT NOT NULL,
  costs_json TEXT,
  metrics_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_backtest_runs_strategy_created ON backtest_runs (strategy_version, created_at);
`,
  down: `
DROP TABLE IF EXISTS journal_notes;
DROP TABLE IF EXISTS paper_trades;
DROP TABLE IF EXISTS trade_plans;
DROP TABLE IF EXISTS decision_events;
DROP TABLE IF EXISTS strategy_configs;
DROP TABLE IF EXISTS backtest_runs;
DROP TABLE IF EXISTS market_snapshots;
`,
};

/**
 * DDL bang candles_htf (V11-1b §1.2) — NGUON THAT DUY NHAT.
 * sqlite-candle-store.ts import hang nay cho ensureHtfSchema(),
 * KHONG copy DDL lan nua (thiet ke §1.4).
 */
export const CANDLES_HTF_SCHEMA = `
CREATE TABLE IF NOT EXISTS candles_htf (
  symbol TEXT NOT NULL,
  provider TEXT NOT NULL,
  tf TEXT NOT NULL CHECK (tf IN ('H1', 'H4', 'D1')),
  ts INTEGER NOT NULL,
  o REAL NOT NULL,
  h REAL NOT NULL,
  l REAL NOT NULL,
  c REAL NOT NULL,
  v REAL NOT NULL,
  volume_kind TEXT NOT NULL DEFAULT 'unknown',
  closed INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (symbol, provider, tf, ts)
);
CREATE INDEX IF NOT EXISTS idx_candles_htf_symbol_tf_ts
  ON candles_htf (symbol, tf, ts);
`;

/**
 * DDL bang contract_specs (V11-1b §1.3) — NGUON THAT DUY NHAT.
 * sqlite-candle-store.ts import hang nay cho
 * ensureContractSpecsSchema(), KHONG copy DDL lan nua (§1.4).
 * Anh xa cot ↔ TS (§1.3): broker_label ↔ brokerSymbol;
 * min_lot/lot_step/max_lot ↔ volumeMin/volumeStep/volumeMax;
 * quote_currency/account_currency ↔ quoteCurrency/accountCurrency;
 * verified_by_user ↔ verifiedByUser; updated_at ↔ fetchedAt.
 * Cot source chi nhan 'user' | 'provider' | 'preset' (v1.2 §4):
 * TS 'manual' -> DB 'user', TS 'broker' -> DB 'provider'
 * (xem toDbContractSource trong sqlite-candle-store.ts).
 */
export const CONTRACT_SPECS_SCHEMA = `
CREATE TABLE IF NOT EXISTS contract_specs (
  symbol TEXT PRIMARY KEY,
  broker_label TEXT NOT NULL,
  contract_size REAL NOT NULL,
  tick_size REAL NOT NULL,
  tick_value REAL NOT NULL,
  quote_currency TEXT NOT NULL,
  account_currency TEXT NOT NULL,
  min_lot REAL NOT NULL,
  lot_step REAL NOT NULL,
  max_lot REAL NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('user', 'provider', 'preset')),
  verified_by_user INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
`;

/**
 * Migration v2 — 2 bang V11-1b (thiet ke R3 V11-1b §1.2–§1.3).
 * down chi drop 2 bang moi — khong dong vao 7 bang G1, khong dong
 * vao candles_m1 / alert_events / bang GD8. KHONG seed preset mau
 * trong up (D-32: preset cho cung form o V11-4b, Founder xac nhan
 * so mau sau — khong bia so tickSize/tickValue/contractSize).
 */
export const V2_MIGRATION: SchemaMigration = {
  version: 2,
  name: "v11-1b-htf-contract-specs",
  up: `${CANDLES_HTF_SCHEMA}${CONTRACT_SPECS_SCHEMA}`,
  down: `
DROP TABLE IF EXISTS contract_specs;
DROP TABLE IF EXISTS candles_htf;
`,
};

/**
 * DDL bang credit_usage_daily (V11-3 §3.2, L-07/D-43) — NGUON THAT
 * DUY NHAT. sqlite-candle-store.ts import hang nay cho
 * ensureCreditUsageSchema(), KHONG copy DDL lan nua (§1.4 V11-1b).
 * Khoa chinh (provider, day): 1 dong / provider / ngay UTC (khop
 * day key cua CreditLedger). Khong cot nao chua key/secret/token.
 */
export const CREDIT_USAGE_DAILY_SCHEMA = `
CREATE TABLE IF NOT EXISTS credit_usage_daily (
  provider TEXT NOT NULL,
  day TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (provider, day)
);
`;

/**
 * Migration v3 — 1 bang V11-3 (thiet ke R3 V11-3 §3.2).
 * down chi drop bang moi — khong dong vao bang cu (G1/V2,
 * candles_m1, alert_events, bang GD8).
 */
export const V3_MIGRATION: SchemaMigration = {
  version: 3,
  name: "v11-3-credit-usage-daily",
  up: CREDIT_USAGE_DAILY_SCHEMA,
  down: `
DROP TABLE IF EXISTS credit_usage_daily;
`,
};

/**
 * Bang diagnostic_events — hotfix WS (ADR-0050 §5.2).
 * kind ∈ {"ws-close", "ws-silence", "chart-refill", "chart-cleared", "mt5-late-response", "htf-load-failed", "mt5-ea-disconnect", "mt5-trade-mode-changed"}; detail la JSON.
 * Khong cot nao chua key/secret/token (code/reason dong socket,
 * thong tin chart — khong mang credential).
 */
export const DIAGNOSTIC_EVENTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS diagnostic_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  kind TEXT NOT NULL,
  detail TEXT NOT NULL
);
`;

/**
 * Migration v4 — 1 bang hotfix WS (thiet ke R3 hotfix §5.2).
 * down chi drop bang moi — khong dong vao bang cu (G1/V2/V3,
 * candles_m1, alert_events, bang GD8).
 */
export const V4_MIGRATION: SchemaMigration = {
  version: 4,
  name: "hotfix-diagnostic-events",
  up: DIAGNOSTIC_EVENTS_SCHEMA,
  down: `
DROP TABLE IF EXISTS diagnostic_events;
`,
};

/**
 * DDL 2 bang V11-4b §6 — NGUON THAT DUY NHAT.
 * - risk_accounts: 1 dong / nguon tai khoan rui ro (paper/manual/mt5/
 *   none — chi luu von + dinh von; chon nguon nao luu o app settings).
 * - risk_config_log: ghi lai moi lan doi risk_account_source hoac gioi
 *   han (D-59): ts, kind, old_value, new_value, note (+ id PK theo mau
 *   cac bang log khac). Khong cot nao chua key/secret/token.
 */
export const RISK_ACCOUNTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS risk_accounts (
  source TEXT PRIMARY KEY,
  capital_usd REAL NOT NULL,
  peak_equity_usd REAL NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS risk_config_log (
  id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,
  kind TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_risk_config_log_ts ON risk_config_log (ts);
`;

/**
 * Migration v5 — 2 bang V11-4b (thiet ke R3 V11-4b §6).
 * down chi drop bang moi — khong dong vao bang cu (G1/V2/V3/V4,
 * candles_m1, alert_events, bang GD8).
 */
export const V5_MIGRATION: SchemaMigration = {
  version: 5,
  name: "v11-4b-risk-accounts",
  up: RISK_ACCOUNTS_SCHEMA,
  down: `
DROP TABLE IF EXISTS risk_config_log;
DROP TABLE IF EXISTS risk_accounts;
`,
};

/**
 * DDL bang plan_hit_events (TPO §3.3) — NGUON THAT DUY NHAT.
 * sqlite-candle-store.ts import hang nay cho
 * ensurePlanHitEventsSchema(), KHONG copy DDL lan nua (§1.4 V11-1b).
 * Append-only: id = `${planId}|${level}` (1 su kien / muc / ke
 * hoach — cham dau tien); khong co cot outcome (ket qua suy ra luc
 * doc). Khong cot nao chua key/secret/token.
 */
export const PLAN_HIT_EVENTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS plan_hit_events (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  decision_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  level TEXT NOT NULL,
  hit_candle_ts INTEGER NOT NULL,
  hit_price REAL NOT NULL,
  ambiguous INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plan_hit_events_plan ON plan_hit_events (plan_id);
CREATE INDEX IF NOT EXISTS idx_plan_hit_events_symbol_tf ON plan_hit_events (symbol, timeframe);
`;

/**
 * Migration v6 — TPO (thiet ke R3 TPO §2/§3.3).
 * - Them cot tp3 vao trade_plans (ke hoach cu giu NULL — doc len
 *   tra tp3 = null, overlay chi ve TP1/TP2).
 * - Tao bang plan_hit_events + 2 index.
 * down: drop bang moi + go cot tp3 (DROP COLUMN — SQLite >= 3.35;
 * sql.js trong repo da ho tro, test xuong/len lai chung minh).
 * Khong dong vao bang cu (G1/V2/V3/V4/V5, candles_m1,
 * alert_events, bang GD8).
 */
export const V6_MIGRATION: SchemaMigration = {
  version: 6,
  name: "tpo-tp3-plan-hit-events",
  up: `
ALTER TABLE trade_plans ADD COLUMN tp3 REAL;
${PLAN_HIT_EVENTS_SCHEMA}`,
  down: `
DROP TABLE IF EXISTS plan_hit_events;
ALTER TABLE trade_plans DROP COLUMN tp3;
`,
};

/** Danh sach migration theo thu tu version tang dan (G1 roi V2 roi V3 roi V4 roi V5 roi V6). */
export const SCHEMA_MIGRATIONS: readonly SchemaMigration[] = [
  G1_MIGRATION,
  V2_MIGRATION,
  V3_MIGRATION,
  V4_MIGRATION,
  V5_MIGRATION,
  V6_MIGRATION,
];

export interface MigrationResult {
  /** Version truoc khi chay. */
  fromVersion: number;
  /** Version sau khi chay. */
  toVersion: number;
  /** Ten migration da ap (rong neu khong co gi de ap — idempotent). */
  applied: string[];
}

/** Doc version schema hien tai cua DB (PRAGMA user_version; DB moi = 0). */
export function getSchemaVersion(db: SqlJsDb): number {
  const value = db.scalar("PRAGMA user_version");
  return typeof value === "number" ? value : 0;
}

function setSchemaVersion(db: SqlJsDb, version: number): void {
  db.exec(`PRAGMA user_version = ${version}`);
}

/**
 * Dua DB len version moi nhat (LATEST_SCHEMA_VERSION). Chay lai khi
 * da o version moi nhat la no-op. Nem loi neu DB dang o version
 * cao hon code biet (schema tuong lai — khong tu dong ha cap).
 */
export function migrateToLatest(db: SqlJsDb): MigrationResult {
  return migrateToVersion(db, LATEST_SCHEMA_VERSION);
}

/**
 * Dua DB ve dung version dich (len hoac xuong). Down chi drop cac
 * bang cua migration bi go — khong dong vao bang cu (candles_m1,
 * alert_events). Nem loi neu target < 0, target > LATEST, hoac DB
 * dang o version cao hon LATEST.
 */
export function migrateToVersion(db: SqlJsDb, targetVersion: number): MigrationResult {
  if (!Number.isInteger(targetVersion) || targetVersion < 0) {
    throw new Error(`Version migration dich phai la so nguyen >= 0, nhan duoc: ${targetVersion}`);
  }
  if (targetVersion > LATEST_SCHEMA_VERSION) {
    throw new Error(
      `Version migration dich ${targetVersion} vuot version moi nhat code biet (${LATEST_SCHEMA_VERSION})`,
    );
  }
  const fromVersion = getSchemaVersion(db);
  if (fromVersion > LATEST_SCHEMA_VERSION) {
    throw new Error(
      `DB dang o schema version ${fromVersion}, cao hon version moi nhat code biet (${LATEST_SCHEMA_VERSION}) — tu choi migration`,
    );
  }
  if (fromVersion === targetVersion) {
    return { fromVersion, toVersion: targetVersion, applied: [] };
  }
  const applied: string[] = [];
  if (fromVersion < targetVersion) {
    for (const m of SCHEMA_MIGRATIONS) {
      if (m.version > fromVersion && m.version <= targetVersion) {
        db.transaction(() => {
          db.exec(m.up);
          setSchemaVersion(db, m.version);
        });
        applied.push(m.name);
      }
    }
  } else {
    for (const m of [...SCHEMA_MIGRATIONS].reverse()) {
      if (m.version <= fromVersion && m.version > targetVersion) {
        db.transaction(() => {
          db.exec(m.down);
          setSchemaVersion(db, m.version - 1);
        });
        applied.push(m.name);
      }
    }
  }
  return { fromVersion, toVersion: targetVersion, applied };
}
