import initSqlJs from "sql.js";

/** @types/sql.js dung `export =` + namespace: lay type qua qualifier. */
export type SqlJsStatic = initSqlJs.SqlJsStatic;
export type SqlValue = initSqlJs.SqlValue;
type SqlJsDatabase = initSqlJs.Database;

/**
 * Lop SQL ben bang sql.js — Giai doan 6, nhom C (doc muc 10; ADR-0024).
 *
 * Ly do chon sql.js (xem ADR-0024 muc 1): thuan JS/WASM, chay duoc ca
 * trong Node (test Vitest) lan trong webview Tauri (browser) ma khong
 * can build native hay plugin Rust. better-sqlite3 bi loai: module
 * native, khong chay duoc trong webview, va build that bai tren VM nay.
 * tauri-plugin-sql bi loai lam phuong an chinh: chi chay phia Rust,
 * khong test duoc trong Node, API bat dong bo khong khop interface
 * CandleStore dong bo — giu lam huong thay the sau nay neu chi phi
 * ghi lai toan bo file cua sql.js vuot nguong tren may that.
 *
 * Mo hinh ben: sql.js giu DB trong bo nho; moi lan doi du lieu, toan bo
 * anh DB duoc export() roi ghi ra file qua callback onPersist. Chi phi
 * do duoc: 43.200 nen M1 (30 ngay, 1 ma) -> file ~3,7 MB (~86 byte/nen),
 * export ~6 ms; uoc tinh 180 ngay x 2 ma ~44 MB. Desktop debounce ghi
 * (xem apps/desktop/src/engine/sqlite-store.ts); Node ghi dong bo ngay.
 * KHONG luu key/secret vao file nay (NFR-08: key o Credential Manager).
 */

/** Gia tri bind duoc cho placeholder `?` (sql.js SqlValue). */
export type SqlParams = SqlValue[];

/** Mot dong ket qua: map ten cot -> gia tri. */
export type SqlRow = Record<string, SqlValue>;

/** Ham khoi dong sql.js; locateFile chi can o browser (Vite `?url`). */
export type SqlJsLocateFile = (file: string) => string;

export interface LoadSqlJsOptions {
  locateFile?: SqlJsLocateFile;
}

/** Nap sql.js (WASM). Trong Node khong can locateFile — sql.js tu tim file wasm. */
export async function loadSqlJs(options: LoadSqlJsOptions = {}): Promise<SqlJsStatic> {
  if (options.locateFile) return initSqlJs({ locateFile: options.locateFile });
  return initSqlJs();
}

/**
 * Wrapper mong quanh sql.js Database: exec/run/all/get + transaction.
 * onPersist duoc goi (voi anh DB moi export) sau moi mutation, KHONG
 * goi giua transaction (tranh ghi file o trang thai nua voi).
 */
export class SqlJsDb {
  /** Callback ghi ben; co the gan sau khi tao (desktop gan sau khi mo file). */
  public onPersist: ((bytes: Uint8Array) => void) | null = null;

  private txDepth = 0;
  private closed = false;

  constructor(
    private readonly db: SqlJsDatabase,
    onPersist?: (bytes: Uint8Array) => void,
  ) {
    if (onPersist) this.onPersist = onPersist;
  }

  /** Chay SQL khong tham so (DDL, BEGIN/COMMIT). Khong goi onPersist. */
  exec(sql: string): void {
    this.assertOpen();
    this.db.exec(sql);
  }

  /**
   * Chay 1 cau INSERT/UPDATE/DELETE co tham so. Tra ve so dong bi doi.
   * Dung prepare/bind de tranh SQL injection tu gia tri.
   */
  run(sql: string, params: SqlParams = []): number {
    this.assertOpen();
    const stmt = this.db.prepare(sql);
    try {
      stmt.run(params);
      return this.db.getRowsModified();
    } finally {
      stmt.free();
      this.persistIfIdle();
    }
  }

  /** Tat ca dong ket qua cua 1 SELECT (rong neu khong co dong). */
  all(sql: string, params: SqlParams = []): SqlRow[] {
    this.assertOpen();
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      const rows: SqlRow[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    } finally {
      stmt.free();
    }
  }

  /** Dong dau tien cua 1 SELECT, hoac null neu khong co. */
  get(sql: string, params: SqlParams = []): SqlRow | null {
    const rows = this.all(sql, params);
    return rows.length > 0 ? rows[0]! : null;
  }

  /** Gia tri vo huong dau tien (vd. COUNT(*)); null neu khong co dong. */
  scalar(sql: string, params: SqlParams = []): SqlValue | null {
    const row = this.get(sql, params);
    if (row === null) return null;
    const first = Object.values(row)[0];
    return first === undefined ? null : first;
  }

  /** Chay fn trong 1 transaction; loi thi rollback va nem lai. */
  transaction<T>(fn: () => T): T {
    this.assertOpen();
    this.txDepth += 1;
    this.db.exec("BEGIN");
    try {
      const out = fn();
      this.db.exec("COMMIT");
      return out;
    } catch (err) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // Rollback loi thi DB da o trang thai khong xac dinh — van nem loi goc.
      }
      throw err;
    } finally {
      this.txDepth -= 1;
      this.persistIfIdle();
    }
  }

  /** Anh nhi phan toan bo DB (ghi ra file de ben). */
  exportBytes(): Uint8Array {
    this.assertOpen();
    return this.db.export();
  }

  /** Giai phong bo nho WASM; moi thao tac sau close() deu throw. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }

  private persistIfIdle(): void {
    if (this.txDepth === 0 && this.onPersist) this.onPersist(this.exportBytes());
  }

  private assertOpen(): void {
    if (this.closed) throw new Error("SqlJsDb da dong");
  }
}

/** Tao SqlJsDb tu anh file (null/rong = DB moi trong). */
export function createSqlJsDb(
  sqlJs: SqlJsStatic,
  bytes?: Uint8Array | null,
  onPersist?: (bytes: Uint8Array) => void,
): SqlJsDb {
  const db =
    bytes !== null && bytes !== undefined && bytes.length > 0
      ? new sqlJs.Database(bytes)
      : new sqlJs.Database();
  return new SqlJsDb(db, onPersist);
}
