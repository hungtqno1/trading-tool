import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createSqlJsDb, loadSqlJs, type SqlJsDb } from "./sqlite-db.js";
import { SqlJsCandleStore } from "./sqlite-candle-store.js";

/**
 * Mo file SQLite bang node:fs — Giai doan 6, nhom C (ADR-0024).
 *
 * CHI DUNG TRONG NODE (test/dev). Module nay import "node:fs" nen
 * KHONG duoc export qua barrel packages/core/src/index.ts va KHONG
 * duoc import tu code chay trong webview (xem ghi chu o
 * packages/providers/src/replay.ts — cung ly do). Desktop dung
 * apps/desktop/src/engine/sqlite-store.ts (lenh Tauri db_read/db_write).
 *
 * Ghi dong bo ngay sau moi mutation (SqlJsDb.onPersist): dong/mo lai
 * doc dung du lieu — phuc vu test khoi phuc sau restart. Desktop
 * debounce ghi (5 s) de tranh ghi lai file ~44 MB moi phut.
 */

/** Kho SQLite mo tu file: DB + store nen + ghi file + dong. */
export interface NodeSqliteFile {
  db: SqlJsDb;
  candles: SqlJsCandleStore;
  path: string;
  /** Ghi toan bo anh DB ra file ngay (goi ca khi khong co thay doi). */
  flush(): void;
  /** Dong DB (giai phong bo nho WASM). Khong tu ghi file. */
  close(): void;
}

/**
 * Mo (hoac tao) file DB tai filePath. File chua co / rong -> DB moi.
 * Thu muc cha duoc tao khi ghi lan dau.
 */
export async function openNodeSqliteFile(filePath: string): Promise<NodeSqliteFile> {
  const sqlJs = await loadSqlJs();
  let bytes: Uint8Array | null = null;
  if (existsSync(filePath)) {
    const raw = readFileSync(filePath);
    if (raw.length > 0) bytes = new Uint8Array(raw);
  }
  let dbRef: SqlJsDb | null = null;
  const flush = (): void => {
    if (dbRef === null) return;
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, dbRef.exportBytes());
  };
  const db = createSqlJsDb(sqlJs, bytes, flush);
  dbRef = db;
  const candles = new SqlJsCandleStore(db);
  return {
    db,
    candles,
    path: filePath,
    flush,
    close: () => db.close(),
  };
}
