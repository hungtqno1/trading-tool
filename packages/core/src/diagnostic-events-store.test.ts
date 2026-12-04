import { describe, expect, it } from "vitest";
import {
  DIAGNOSTIC_EVENTS_KEEP,
  InMemoryDiagnosticEventsStore,
  SqlJsDiagnosticEventsStore,
  SwitchableDiagnosticEventsStore,
} from "./diagnostic-events-store.js";
import { createSqlJsDb, loadSqlJs, type SqlJsDb } from "./sqlite-db.js";
import { migrateToLatest } from "./sqlite-migrations.js";

const sqlJsPromise = loadSqlJs();

async function openMemoryBacked(): Promise<{ db: SqlJsDb; reopen: () => Promise<SqlJsDb> }> {
  const sqlJs = await sqlJsPromise;
  let bytes: Uint8Array | null = null;
  const db = createSqlJsDb(sqlJs, null, (b) => {
    bytes = b;
  });
  return {
    db,
    reopen: async () => {
      const sqlJs2 = await sqlJsPromise;
      return createSqlJsDb(sqlJs2, bytes);
    },
  };
}

describe("InMemoryDiagnosticEventsStore", () => {
  it("record/recent: moi nhat truoc; recent(0) rong; prune giu N moi nhat; clear xoa het", () => {
    const store = new InMemoryDiagnosticEventsStore();
    store.record({ ts: 100, kind: "ws-close", detail: `{"code":1006}` });
    store.record({ ts: 200, kind: "chart-refill", detail: `{}` });
    store.record({ ts: 300, kind: "chart-cleared", detail: `{}` });
    expect(store.recent(2).map((e) => e.ts)).toEqual([300, 200]);
    expect(store.recent(0)).toEqual([]);
    expect(store.recent(-1)).toEqual([]);
    store.prune(2);
    expect(store.recent(10).map((e) => e.ts)).toEqual([300, 200]);
    store.clear();
    expect(store.recent(10)).toEqual([]);
  });
});

describe("SqlJsDiagnosticEventsStore", () => {
  it("record/recent/prune/clear tren SQLite (migration v4)", async () => {
    const { db } = await openMemoryBacked();
    migrateToLatest(db);
    const store = new SqlJsDiagnosticEventsStore(db);
    store.record({ ts: 100, kind: "ws-close", detail: `{"code":1006,"reason":""}` });
    store.record({ ts: 200, kind: "chart-refill", detail: `{"m1Length":5000}` });
    const all = store.recent(10);
    expect(all).toHaveLength(2);
    expect(all[0]?.ts).toBe(200);
    expect(all[0]?.kind).toBe("chart-refill");
    expect(all[1]?.detail).toBe(`{"code":1006,"reason":""}`);
    store.clear();
    expect(store.recent(10)).toEqual([]);
  });

  it("prune ve 200 dong gan nhat khi insert (dong cu nhat bi xoa)", async () => {
    const { db } = await openMemoryBacked();
    migrateToLatest(db);
    const store = new SqlJsDiagnosticEventsStore(db);
    for (let i = 1; i <= DIAGNOSTIC_EVENTS_KEEP + 5; i++) {
      store.record({ ts: i, kind: "ws-close", detail: `{}` });
    }
    const all = store.recent(500);
    expect(all).toHaveLength(DIAGNOSTIC_EVENTS_KEEP);
    expect(all[0]?.ts).toBe(205); // moi nhat
    expect(all[all.length - 1]?.ts).toBe(6); // cu nhat con lai (1-5 da prune)
  });

  it("ben qua reopen (ghi file anh DB roi mo lai)", async () => {
    const { db, reopen } = await openMemoryBacked();
    migrateToLatest(db);
    const store = new SqlJsDiagnosticEventsStore(db);
    store.record({ ts: 100, kind: "ws-close", detail: `{"code":1011}` });
    const db2 = await reopen();
    const store2 = new SqlJsDiagnosticEventsStore(db2);
    expect(store2.recent(10)).toHaveLength(1);
    expect(store2.recent(10)[0]?.detail).toBe(`{"code":1011}`);
  });
});

describe("SwitchableDiagnosticEventsStore", () => {
  it("ghi bo nho truoc, switchTo migration sang SQLite, sau do ghi thang ben", async () => {
    const store = new SwitchableDiagnosticEventsStore();
    store.record({ ts: 1, kind: "ws-close", detail: `{}` });
    store.record({ ts: 2, kind: "chart-refill", detail: `{}` });
    expect(store.isDurable).toBe(false);
    const { db } = await openMemoryBacked();
    migrateToLatest(db);
    const sql = new SqlJsDiagnosticEventsStore(db);
    store.switchTo(sql);
    expect(store.isDurable).toBe(true);
    expect(store.recent(10)).toHaveLength(2);
    expect(sql.recent(10)).toHaveLength(2);
    store.record({ ts: 3, kind: "chart-cleared", detail: `{}` });
    expect(sql.recent(10)).toHaveLength(3);
    expect(sql.recent(10)[0]?.ts).toBe(3);
  });
});
