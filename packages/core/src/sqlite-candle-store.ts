import { CandleAggregator } from "./candle-aggregator.js";
import type { CandleStore, GapRange } from "./candle-store.js";
import { MINUTE_MS } from "./candle-store.js";
import type { ContractSpecStore } from "./contract-spec-store.js";
import type { ContractSpec } from "./contract-specs.js";
import { isVolumeKind, type VolumeKind } from "./data-quality.js";
import type { HtfCandleStore, HtfTimeframe } from "./htf-store.js";
import { isValidContractSpec } from "./contract-specs.js";
import type { MarketSnapshotRow } from "./snapshot-fingerprint.js";
import type { SqlJsDb, SqlRow, SqlValue } from "./sqlite-db.js";
import {
  CANDLES_HTF_SCHEMA,
  CONTRACT_SPECS_SCHEMA,
  CREDIT_USAGE_DAILY_SCHEMA,
} from "./sqlite-migrations.js";
import type { Candle } from "./types.js";
import type { CreditUsageStore } from "./credit-ledger.js";

/**
 * CandleStore ben bang SQLite (sql.js) — Giai doan 6, nhom C
 * (doc muc 10; ADR-0024). Cung interface CandleStore nhu
 * InMemoryCandleStore (ADR-0006) nen nguoi goi khong doi.
 *
 * Schema (doc muc 10, bang candles_m1): khoa chinh (symbol, ts);
 * giu 180 ngay M1, don tu dong bang prune(). Them 2 cot so voi muc 10
 * de giu du kieu Candle: `closed` (nen da dong) va `missing`
 * (placeholder chua co du lieu that). Cot `source` giu theo muc 10
 * (nha cung cap goc) nhung hien de NULL: kieu Candle khong mang
 * source, se dien khi IngestionService ghi nguon vao sau.
 *
 * Quy tac ghi: chi nen M1 goc; nen khung gop tinh lai khi doc
 * (getAggregated). save() ghi de theo (symbol, ts). Nen placeholder
 * (missing=true) KHONG nen ghi vao day: findGaps() coi "da co dong"
 * la khong thieu — ghi placeholder se lam mat gap (xem engine:
 * persistClosedCandles chi luu nen that da dong).
 */

/** DDL bang candles_m1 (idempotent — goi moi lan mo DB). */
export const CANDLES_M1_SCHEMA = `
CREATE TABLE IF NOT EXISTS candles_m1 (
  symbol TEXT NOT NULL,
  ts INTEGER NOT NULL,
  o REAL NOT NULL,
  h REAL NOT NULL,
  l REAL NOT NULL,
  c REAL NOT NULL,
  v REAL NOT NULL,
  source TEXT,
  gap_filled INTEGER NOT NULL DEFAULT 0,
  closed INTEGER NOT NULL DEFAULT 1,
  missing INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (symbol, ts)
);
CREATE INDEX IF NOT EXISTS idx_candles_m1_symbol_ts ON candles_m1 (symbol, ts);
`;

export function ensureCandlesSchema(db: SqlJsDb): void {
  db.exec(CANDLES_M1_SCHEMA);
}

/**
 * DDL bang market_snapshots (V11-1, TC-23) — BAN SAO cua dinh nghia
 * trong G1_MIGRATION (sqlite-migrations.ts), chi de SqlJsCandleStore
 * tu tao bang khi app chua chay migration G1. Nguon that duy nhat la
 * G1_MIGRATION.up; test doi chieu 2 DDL (xem sqlite-candle-store.test.ts).
 */
export const MARKET_SNAPSHOTS_SCHEMA = `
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
`;

export function ensureMarketSnapshotsSchema(db: SqlJsDb): void {
  db.exec(MARKET_SNAPSHOTS_SCHEMA);
}

/**
 * DDL bang candles_htf (V11-1b §1.2) — import tu sqlite-migrations.ts
 * (nguon that duy nhat), KHONG copy DDL lan nua (§1.4).
 */
export function ensureHtfSchema(db: SqlJsDb): void {
  db.exec(CANDLES_HTF_SCHEMA);
}

/**
 * DDL bang contract_specs (V11-1b §1.3) — import tu sqlite-migrations.ts
 * (nguon that duy nhat), KHONG copy DDL lan nua (§1.4).
 */
export function ensureContractSpecsSchema(db: SqlJsDb): void {
  db.exec(CONTRACT_SPECS_SCHEMA);
}

/**
 * DDL bang credit_usage_daily (V11-3 §3.2, L-07) — import tu
 * sqlite-migrations.ts (nguon that duy nhat), KHONG copy DDL lan nua.
 */
export function ensureCreditUsageSchema(db: SqlJsDb): void {
  db.exec(CREDIT_USAGE_DAILY_SCHEMA);
}

/**
 * Anh xa source TS -> gia tri cot DB (§1.3): 'manual' -> 'user',
 * 'broker' -> 'provider' (broker cung la mot nguon provider du lieu
 * spec); 'provider'/'preset' giu nguyen.
 */
export function toDbContractSource(source: ContractSpec["source"]): string {
  if (source === "manual") return "user";
  if (source === "broker") return "provider";
  return source;
}

/**
 * Anh xa gia tri cot DB -> source TS (§1.3): 'user' -> 'manual',
 * 'provider' -> 'provider' (mat phan biet 'broker'/'provider' goc —
 * theo thiet ke, broker duoc gop vao provider), 'preset' -> 'preset'.
 */
export function fromDbContractSource(value: string): ContractSpec["source"] {
  if (value === "user") return "manual";
  if (value === "preset") return "preset";
  return "provider";
}

function toMarketSnapshotRow(row: SqlRow): MarketSnapshotRow {
  return {
    id: String(row["id"] ?? ""),
    symbol: String(row["symbol"] ?? ""),
    provider: String(row["provider"] ?? ""),
    timeframe: String(row["timeframe"] ?? ""),
    ts: num(row["ts"]),
    bid: row["bid"] === null || row["bid"] === undefined ? null : num(row["bid"]),
    ask: row["ask"] === null || row["ask"] === undefined ? null : num(row["ask"]),
    last: row["last"] === null || row["last"] === undefined ? null : num(row["last"]),
    spread: row["spread"] === null || row["spread"] === undefined ? null : num(row["spread"]),
    dataAgeMs: num(row["data_age_ms"]),
    qualityFlags: String(row["quality_flags"] ?? ""),
  };
}

function toCandle(row: SqlRow): Candle {
  const c: Candle = {
    ts: row["ts"] as number,
    o: row["o"] as number,
    h: row["h"] as number,
    l: row["l"] as number,
    c: row["c"] as number,
    v: row["v"] as number,
    closed: row["closed"] === 1,
  };
  if (row["missing"] === 1) c.missing = true;
  if (row["gap_filled"] === 1) c.gapFilled = true;
  return c;
}

function toHtfCandle(row: SqlRow): Candle {
  const c: Candle = {
    ts: row["ts"] as number,
    o: row["o"] as number,
    h: row["h"] as number,
    l: row["l"] as number,
    c: row["c"] as number,
    v: row["v"] as number,
    closed: row["closed"] === 1,
  };
  const kind = row["volume_kind"];
  c.volumeKind = typeof kind === "string" && isVolumeKind(kind) ? (kind as VolumeKind) : "unknown";
  return c;
}

function toContractSpec(row: SqlRow): ContractSpec {
  const spec: ContractSpec = {
    symbol: String(row["symbol"] ?? ""),
    brokerSymbol: String(row["broker_label"] ?? ""),
    tickSize: num(row["tick_size"]),
    tickValue: num(row["tick_value"]),
    contractSize: num(row["contract_size"]),
    volumeMin: num(row["min_lot"]),
    volumeMax: num(row["max_lot"]),
    volumeStep: num(row["lot_step"]),
    quoteCurrency: String(row["quote_currency"] ?? ""),
    accountCurrency: String(row["account_currency"] ?? ""),
    source: fromDbContractSource(String(row["source"] ?? "")),
    verifiedByUser: row["verified_by_user"] === 1,
    fetchedAt: num(row["updated_at"]),
  };
  return spec;
}

function num(value: SqlValue | undefined): number {
  return typeof value === "number" ? value : 0;
}

/** CandleStore SQLite: moi mutation deu persist qua SqlJsDb.onPersist. */
export class SqlJsCandleStore implements CandleStore {
  constructor(private readonly db: SqlJsDb) {
    ensureCandlesSchema(db);
  }

  save(symbol: string, candles: readonly Candle[]): number {
    if (candles.length === 0) return 0;
    // Giao dich: ghi hang loat nhanh hon nhieu so voi auto-commit
    // tung dong (do tren VM: 43.200 dong khong giao dich mat ~15 s),
    // va onPersist chi chay 1 lan sau COMMIT (xem SqlJsDb).
    return this.db.transaction(() => {
      for (const c of candles) {
        this.db.run(
          `INSERT OR REPLACE INTO candles_m1
           (symbol, ts, o, h, l, c, v, source, gap_filled, closed, missing)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
          [
            symbol,
            c.ts,
            c.o,
            c.h,
            c.l,
            c.c,
            c.v,
            c.gapFilled === true ? 1 : 0,
            c.closed ? 1 : 0,
            c.missing === true ? 1 : 0,
          ],
        );
      }
      return candles.length;
    });
  }

  get(symbol: string, from: number, to: number): Candle[] {
    return this.db
      .all(
        `SELECT ts, o, h, l, c, v, gap_filled, closed, missing FROM candles_m1
         WHERE symbol = ? AND ts >= ? AND ts <= ? ORDER BY ts ASC`,
        [symbol, from, to],
      )
      .map(toCandle);
  }

  getAggregated(symbol: string, timeframeMinutes: number, from: number, to: number): Candle[] {
    const m1 = this.get(symbol, from, to).filter((c) => c.closed === true);
    return CandleAggregator.aggregate(m1, timeframeMinutes);
  }

  findGaps(symbol: string, from: number, to: number): GapRange[] {
    const rows = this.db.all(`SELECT ts FROM candles_m1 WHERE symbol = ? AND ts >= ? AND ts <= ?`, [
      symbol,
      Math.ceil(from / MINUTE_MS) * MINUTE_MS,
      Math.floor(to / MINUTE_MS) * MINUTE_MS,
    ]);
    const have = new Set(rows.map((r) => num(r["ts"])));
    const start = Math.ceil(from / MINUTE_MS) * MINUTE_MS;
    const end = Math.floor(to / MINUTE_MS) * MINUTE_MS;
    const gaps: GapRange[] = [];
    let gapStart: number | null = null;
    let prev = -1;
    for (let ts = start; ts <= end; ts += MINUTE_MS) {
      if (!have.has(ts)) {
        if (gapStart === null) gapStart = ts;
        prev = ts;
      } else if (gapStart !== null) {
        gaps.push({ from: gapStart, to: prev });
        gapStart = null;
      }
    }
    if (gapStart !== null) gaps.push({ from: gapStart, to: prev });
    return gaps;
  }

  latest(symbol: string): Candle | null {
    const row = this.db.get(
      `SELECT ts, o, h, l, c, v, gap_filled, closed, missing FROM candles_m1
       WHERE symbol = ? ORDER BY ts DESC LIMIT 1`,
      [symbol],
    );
    return row === null ? null : toCandle(row);
  }

  count(symbol: string): number {
    return num(this.db.scalar(`SELECT COUNT(*) FROM candles_m1 WHERE symbol = ?`, [symbol]));
  }

  symbols(): string[] {
    return this.db
      .all(`SELECT DISTINCT symbol FROM candles_m1 ORDER BY symbol ASC`)
      .map((r) => String(r["symbol"]));
  }

  prune(cutoffMs: number): number {
    return this.db.run(`DELETE FROM candles_m1 WHERE ts < ?`, [cutoffMs]);
  }

  clear(symbol: string): void {
    this.db.run(`DELETE FROM candles_m1 WHERE symbol = ?`, [symbol]);
  }

  /**
   * V11-1 (TC-23): ghi 1 dong market_snapshots (dau van du lieu).
   * Ghi de theo id (INSERT OR REPLACE) nen goi lai cung snapshot la
   * an toan. Tu tao bang neu chua co (xem MARKET_SNAPSHOTS_SCHEMA).
   */
  saveMarketSnapshot(row: MarketSnapshotRow): void {
    ensureMarketSnapshotsSchema(this.db);
    this.db.run(
      `INSERT OR REPLACE INTO market_snapshots
       (id, symbol, provider, timeframe, ts, bid, ask, last, spread, data_age_ms, quality_flags)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.symbol,
        row.provider,
        row.timeframe,
        row.ts,
        row.bid,
        row.ask,
        row.last,
        row.spread,
        row.dataAgeMs,
        row.qualityFlags,
      ],
    );
  }

  /** Doc 1 snapshot theo id; null khi chua co. */
  getMarketSnapshot(id: string): MarketSnapshotRow | null {
    ensureMarketSnapshotsSchema(this.db);
    const row = this.db.get(`SELECT * FROM market_snapshots WHERE id = ?`, [id]);
    return row === null ? null : toMarketSnapshotRow(row);
  }

  /** Liet ke snapshot cua symbol trong [from, to] (de backtest tai lap, TC-23). */
  listMarketSnapshots(symbol: string, from: number, to: number): MarketSnapshotRow[] {
    ensureMarketSnapshotsSchema(this.db);
    return this.db
      .all(
        `SELECT * FROM market_snapshots
         WHERE symbol = ? AND ts >= ? AND ts <= ? ORDER BY ts ASC`,
        [symbol, from, to],
      )
      .map(toMarketSnapshotRow);
  }

  // ---- Nen HTF (V11-1b §3) ----

  /**
   * Luu nen HTF da dong; ghi de theo khoa chinh (INSERT OR REPLACE).
   * Chi nhan nen closed, khong missing. Dung cho luong TAI TRUC TIEP
   * tu provider (§4.3). Tu tao bang neu chua co.
   */
  saveHtf(symbol: string, provider: string, tf: HtfTimeframe, candles: readonly Candle[]): number {
    const valid = candles.filter((c) => c.closed === true && c.missing !== true);
    if (valid.length === 0) return 0;
    ensureHtfSchema(this.db);
    return this.db.transaction(() => {
      let saved = 0;
      for (const c of valid) {
        saved += this.db.run(
          `INSERT OR REPLACE INTO candles_htf
           (symbol, provider, tf, ts, o, h, l, c, v, volume_kind, closed)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            symbol,
            provider,
            tf,
            c.ts,
            c.o,
            c.h,
            c.l,
            c.c,
            c.v,
            c.volumeKind ?? "unknown",
            c.closed ? 1 : 0,
          ],
        );
      }
      return saved;
    });
  }

  /**
   * Luu nen HTF da dong NHUNG chi khi chua co nen cho bucket do
   * (INSERT OR IGNORE). Dung cho luong PERSIST gop tu M1 (§4.3):
   * nen gop khong bao gio ghi de nen provider that da co.
   * Tra ve so nen da ghi them.
   */
  saveHtfIfAbsent(
    symbol: string,
    provider: string,
    tf: HtfTimeframe,
    candles: readonly Candle[],
  ): number {
    const valid = candles.filter((c) => c.closed === true && c.missing !== true);
    if (valid.length === 0) return 0;
    ensureHtfSchema(this.db);
    return this.db.transaction(() => {
      let saved = 0;
      for (const c of valid) {
        saved += this.db.run(
          `INSERT OR IGNORE INTO candles_htf
           (symbol, provider, tf, ts, o, h, l, c, v, volume_kind, closed)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            symbol,
            provider,
            tf,
            c.ts,
            c.o,
            c.h,
            c.l,
            c.c,
            c.v,
            c.volumeKind ?? "unknown",
            c.closed ? 1 : 0,
          ],
        );
      }
      return saved;
    });
  }

  getHtf(symbol: string, provider: string, tf: HtfTimeframe, from: number, to: number): Candle[] {
    ensureHtfSchema(this.db);
    return this.db
      .all(
        `SELECT ts, o, h, l, c, v, volume_kind, closed FROM candles_htf
         WHERE symbol = ? AND provider = ? AND tf = ? AND ts >= ? AND ts <= ?
         ORDER BY ts ASC`,
        [symbol, provider, tf, from, to],
      )
      .map(toHtfCandle);
  }

  latestHtf(symbol: string, provider: string, tf: HtfTimeframe): Candle | null {
    ensureHtfSchema(this.db);
    const row = this.db.get(
      `SELECT ts, o, h, l, c, v, volume_kind, closed FROM candles_htf
       WHERE symbol = ? AND provider = ? AND tf = ? ORDER BY ts DESC LIMIT 1`,
      [symbol, provider, tf],
    );
    return row === null ? null : toHtfCandle(row);
  }

  countHtf(symbol: string, provider: string, tf: HtfTimeframe): number {
    ensureHtfSchema(this.db);
    return num(
      this.db.scalar(
        `SELECT COUNT(*) FROM candles_htf WHERE symbol = ? AND provider = ? AND tf = ?`,
        [symbol, provider, tf],
      ),
    );
  }

  pruneHtf(tf: HtfTimeframe, cutoffMs: number): number {
    ensureHtfSchema(this.db);
    return this.db.run(`DELETE FROM candles_htf WHERE tf = ? AND ts < ?`, [tf, cutoffMs]);
  }

  clearHtf(symbol: string, provider: string, tf: HtfTimeframe): void {
    ensureHtfSchema(this.db);
    this.db.run(`DELETE FROM candles_htf WHERE symbol = ? AND provider = ? AND tf = ?`, [
      symbol,
      provider,
      tf,
    ]);
  }

  // ---- Contract specs (V11-1b §7.3) ----

  /**
   * Luu (ghi de theo symbol) 1 spec. Spec khong hop le thi throw
   * (khong ghi spec rac vao DB). Tu tao bang neu chua co.
   */
  saveContractSpec(spec: ContractSpec): void {
    if (!isValidContractSpec(spec)) {
      throw new Error("ContractSpec khong hop le — tu choi ghi vao store");
    }
    ensureContractSpecsSchema(this.db);
    this.db.run(
      `INSERT OR REPLACE INTO contract_specs
       (symbol, broker_label, contract_size, tick_size, tick_value,
        quote_currency, account_currency, min_lot, lot_step, max_lot,
        source, verified_by_user, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        spec.symbol,
        spec.brokerSymbol,
        spec.contractSize,
        spec.tickSize,
        spec.tickValue,
        spec.quoteCurrency,
        spec.accountCurrency,
        spec.volumeMin,
        spec.volumeStep,
        spec.volumeMax,
        toDbContractSource(spec.source),
        spec.verifiedByUser ? 1 : 0,
        spec.fetchedAt,
      ],
    );
  }

  getContractSpec(symbol: string): ContractSpec | null {
    ensureContractSpecsSchema(this.db);
    const row = this.db.get(`SELECT * FROM contract_specs WHERE symbol = ?`, [symbol]);
    if (row === null) return null;
    const spec = toContractSpec(row);
    return isValidContractSpec(spec) ? spec : null;
  }

  listContractSpecs(): ContractSpec[] {
    ensureContractSpecsSchema(this.db);
    return this.db
      .all(`SELECT * FROM contract_specs ORDER BY symbol ASC`)
      .map(toContractSpec)
      .filter((s) => isValidContractSpec(s));
  }

  // ---- Credit usage theo ngay (V11-3 §3.2, L-07) ----

  /**
   * Doc so credit da dung cua provider trong ngay (khoa YYYY-MM-DD
   * UTC); 0 khi chua co dong. Tu tao bang neu chua co.
   */
  loadCreditUsage(provider: string, day: string): number {
    ensureCreditUsageSchema(this.db);
    const row = this.db.get(`SELECT used FROM credit_usage_daily WHERE provider = ? AND day = ?`, [
      provider,
      day,
    ]);
    return row === null ? 0 : num(row["used"]);
  }

  /**
   * Ghi de so credit da dung cua provider trong ngay (INSERT OR
   * REPLACE). Tu tao bang neu chua co.
   */
  saveCreditUsage(provider: string, day: string, used: number): void {
    ensureCreditUsageSchema(this.db);
    this.db.run(
      `INSERT OR REPLACE INTO credit_usage_daily (provider, day, used) VALUES (?, ?, ?)`,
      [provider, day, used],
    );
  }

  /**
   * Xoa cac ngay cu hon cutoffDayUtc (khoa YYYY-MM-DD, so sanh chuoi
   * — dung vi dinh dang ngay co dinh). Tra ve so dong da xoa.
   * V11-3: giu 30 ngay gan nhat (goi o openDesktopStorage).
   */
  pruneCreditUsage(cutoffDayUtc: string): number {
    ensureCreditUsageSchema(this.db);
    return this.db.run(`DELETE FROM credit_usage_daily WHERE day < ?`, [cutoffDayUtc]);
  }

  /** Xoa toan bo nhat ky credit (chi dung cho test / reset). */
  clearCreditUsage(): void {
    ensureCreditUsageSchema(this.db);
    this.db.run(`DELETE FROM credit_usage_daily`);
  }
}

/**
 * Adapter HtfCandleStore tren SqlJsCandleStore (V11-1b §3, §7.3).
 * Can adapter vi ten method save/get/prune cua CandleStore (M1)
 * trung ten nhung khac chu ky voi HtfCandleStore/ContractSpecStore
 * — 1 class khong the implement ca 2 interface cung luc. Method
 * that (saveHtf/getHtf/...) van nam tren SqlJsCandleStore theo
 * thiet ke; adapter chi chuyen tiep dung ten interface.
 */
export class SqlJsHtfStore implements HtfCandleStore {
  constructor(private readonly store: SqlJsCandleStore) {}

  save(symbol: string, provider: string, tf: HtfTimeframe, candles: readonly Candle[]): number {
    return this.store.saveHtf(symbol, provider, tf, candles);
  }

  saveIfAbsent(
    symbol: string,
    provider: string,
    tf: HtfTimeframe,
    candles: readonly Candle[],
  ): number {
    return this.store.saveHtfIfAbsent(symbol, provider, tf, candles);
  }

  get(symbol: string, provider: string, tf: HtfTimeframe, from: number, to: number): Candle[] {
    return this.store.getHtf(symbol, provider, tf, from, to);
  }

  latest(symbol: string, provider: string, tf: HtfTimeframe): Candle | null {
    return this.store.latestHtf(symbol, provider, tf);
  }

  count(symbol: string, provider: string, tf: HtfTimeframe): number {
    return this.store.countHtf(symbol, provider, tf);
  }

  prune(tf: HtfTimeframe, cutoffMs: number): number {
    return this.store.pruneHtf(tf, cutoffMs);
  }

  clear(symbol: string, provider: string, tf: HtfTimeframe): void {
    this.store.clearHtf(symbol, provider, tf);
  }
}

/** Adapter ContractSpecStore tren SqlJsCandleStore (V11-1b §7.3) — ly do nhu tren. */
export class SqlJsContractSpecStore implements ContractSpecStore {
  constructor(private readonly store: SqlJsCandleStore) {}

  save(spec: ContractSpec): void {
    this.store.saveContractSpec(spec);
  }

  get(symbol: string): ContractSpec | null {
    return this.store.getContractSpec(symbol);
  }

  list(): ContractSpec[] {
    return this.store.listContractSpecs();
  }
}

/**
 * Adapter CreditUsageStore tren SqlJsCandleStore (V11-3 §3.2, L-07)
 * — ly do nhu SqlJsHtfStore: 1 class khong the implement ca
 * CandleStore lan CreditUsageStore cung luc (ten method trung nhau
 * nhung khac chu ky). Method that (load/save/pruneCreditUsage) van
 * nam tren SqlJsCandleStore theo thiet ke; adapter chi chuyen tiep.
 */
export class SqlJsCreditUsageStore implements CreditUsageStore {
  constructor(private readonly store: SqlJsCandleStore) {}

  load(providerId: string, dayUtc: string): number {
    return this.store.loadCreditUsage(providerId, dayUtc);
  }

  save(providerId: string, dayUtc: string, used: number): void {
    this.store.saveCreditUsage(providerId, dayUtc, used);
  }

  clear(): void {
    this.store.clearCreditUsage();
  }
}

/** So ngay toi da cua 1 cua so migration (gioi han bo nho moi lo). */
export const MIGRATION_CHUNK_DAYS = 30;

/**
 * Migration tu kho cu (vd. InMemoryCandleStore) sang kho dich.
 * Doc toan bo nen cua moi symbol 1 lan (da sap xep theo ts) roi ghi
 * sang dich theo tung lo `chunkDays` ngay — moi lo la 1 transaction
 * nen file ben chi ghi lai sau moi lo. Tra ve tong so nen da sao chep.
 * Kho dich ghi de theo (symbol, ts) nen chay lai migration la an toan.
 * Luu y: doc 1 lan giu toan bo nen cua 1 symbol trong bo nho tam
 * (180 ngay M1 ~ 260k nen); chap nhan duoc cho migration chay 1 lan
 * luc mo app, khi kho nguon thuong chi co du lieu cua phien hien tai.
 */
export function migrateCandleStore(
  source: CandleStore,
  target: CandleStore,
  chunkDays: number = MIGRATION_CHUNK_DAYS,
): number {
  if (!Number.isFinite(chunkDays) || chunkDays <= 0) {
    throw new Error(`So ngay moi cua so migration phai > 0, nhan duoc: ${chunkDays}`);
  }
  const chunkMs = chunkDays * 86_400_000;
  let copied = 0;
  for (const symbol of source.symbols()) {
    const last = source.latest(symbol);
    if (last === null) continue;
    const all = source.get(symbol, 0, last.ts);
    for (let i = 0; i < all.length; i += chunkMs / MINUTE_MS) {
      const batch = all.slice(i, i + chunkMs / MINUTE_MS);
      if (batch.length > 0) copied += target.save(symbol, batch);
    }
  }
  return copied;
}
