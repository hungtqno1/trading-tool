import { CandleAggregator } from "./candle-aggregator.js";
import type { CandleStore, GapRange } from "./candle-store.js";
import { MINUTE_MS } from "./candle-store.js";
import type { SqlJsDb, SqlRow, SqlValue } from "./sqlite-db.js";
import type { Candle } from "./types.js";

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
