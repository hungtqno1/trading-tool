import { describe, expect, it } from "vitest";
import { createSqlJsDb, loadSqlJs } from "./sqlite-db.js";

const sqlJsPromise = loadSqlJs();

describe("SqlJsDb — wrapper sql.js", () => {
  it("run/all/get/scalar doc-ghi dung kieu", async () => {
    const sqlJs = await sqlJsPromise;
    const db = createSqlJsDb(sqlJs);
    db.exec(`CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT, score REAL)`);
    expect(db.run(`INSERT INTO t VALUES (?, ?, ?)`, [1, "a", 1.5])).toBe(1);
    expect(db.run(`INSERT INTO t VALUES (?, ?, ?)`, [2, "b", 2.5])).toBe(1);
    expect(db.all(`SELECT * FROM t ORDER BY id`)).toEqual([
      { id: 1, name: "a", score: 1.5 },
      { id: 2, name: "b", score: 2.5 },
    ]);
    expect(db.get(`SELECT * FROM t WHERE id = ?`, [2])).toEqual({ id: 2, name: "b", score: 2.5 });
    expect(db.get(`SELECT * FROM t WHERE id = ?`, [99])).toBeNull();
    expect(db.scalar(`SELECT COUNT(*) FROM t`)).toBe(2);
    db.close();
  });

  it("transaction commit ghi het; loi thi rollback toan bo", async () => {
    const sqlJs = await sqlJsPromise;
    const db = createSqlJsDb(sqlJs);
    db.exec(`CREATE TABLE t (id INTEGER PRIMARY KEY)`);
    db.transaction(() => {
      db.run(`INSERT INTO t VALUES (?)`, [1]);
      db.run(`INSERT INTO t VALUES (?)`, [2]);
    });
    expect(db.scalar(`SELECT COUNT(*) FROM t`)).toBe(2);
    expect(() =>
      db.transaction(() => {
        db.run(`INSERT INTO t VALUES (?)`, [3]);
        throw new Error("loi gia");
      }),
    ).toThrow("loi gia");
    expect(db.scalar(`SELECT COUNT(*) FROM t`)).toBe(2);
    db.close();
  });

  it("onPersist chi goi 1 lan sau transaction (khong goi giua chung)", async () => {
    const sqlJs = await sqlJsPromise;
    let calls = 0;
    const db = createSqlJsDb(sqlJs, null, () => {
      calls += 1;
    });
    db.exec(`CREATE TABLE t (id INTEGER PRIMARY KEY)`);
    db.transaction(() => {
      db.run(`INSERT INTO t VALUES (?)`, [1]);
      db.run(`INSERT INTO t VALUES (?)`, [2]);
      expect(calls).toBe(0);
    });
    expect(calls).toBe(1);
    db.run(`INSERT INTO t VALUES (?)`, [3]);
    expect(calls).toBe(2);
    db.close();
  });

  it("exportBytes -> mo lai doc dung; close xong thao tac nao cung throw", async () => {
    const sqlJs = await sqlJsPromise;
    const db = createSqlJsDb(sqlJs);
    db.exec(`CREATE TABLE t (v TEXT)`);
    db.run(`INSERT INTO t VALUES (?)`, ["xin chao"]);
    const bytes = db.exportBytes();
    expect(bytes.length).toBeGreaterThan(0);
    const db2 = createSqlJsDb(sqlJs, bytes);
    expect(db2.scalar(`SELECT v FROM t`)).toBe("xin chao");
    db.close();
    db2.close();
    expect(() => db.run(`INSERT INTO t VALUES (?)`, ["x"])).toThrow("da dong");
    expect(() => db.exportBytes()).toThrow("da dong");
  });

  it("mo DB tu anh rong/null thi la DB moi trong", async () => {
    const sqlJs = await sqlJsPromise;
    const empty = createSqlJsDb(sqlJs, new Uint8Array(0));
    empty.exec(`CREATE TABLE t (id INTEGER)`);
    expect(empty.scalar(`SELECT COUNT(*) FROM t`)).toBe(0);
    empty.close();
    const fresh = createSqlJsDb(sqlJs, null);
    expect(fresh.all(`SELECT name FROM sqlite_master WHERE type = 'table'`)).toEqual([]);
    fresh.close();
  });
});
