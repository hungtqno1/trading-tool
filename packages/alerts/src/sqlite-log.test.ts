import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSqlJsDb, loadSqlJs, type SqlJsDb } from "@goldpulse/core";
import { AlertLog, type AlertLogEntry } from "./log.js";
import { computeAlertStats } from "./stats.js";
import { SqlJsAlertLog, loadAlertEntries, migrateAlertLog } from "./sqlite-log.js";
import type { AlertRule } from "./types.js";

const sqlJsPromise = loadSqlJs();

function entry(overrides: Partial<AlertLogEntry> = {}): AlertLogEntry {
  return {
    id: "r1-PRE-1000",
    ruleId: "r1",
    stage: "PRE",
    barTs: 1000,
    firedAt: 1500,
    price: 100,
    deliveredChannels: [],
    symbol: "XAUUSD",
    side: "BUY",
    timeframe: "M9",
    ...overrides,
  };
}

/** Mo DB tren bo nho; onPersist ghi anh DB vao bien de gia lap dong/mo lai. */
async function openMemoryBacked(): Promise<{
  db: SqlJsDb;
  reopen: () => Promise<SqlJsDb>;
}> {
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

describe("SqlJsAlertLog — nhat ky ben", () => {
  it("add/list/markDelivered ghi xuong DB; mo lai doc dung du lieu", async () => {
    const { db, reopen } = await openMemoryBacked();
    const log = new SqlJsAlertLog(db);
    log.add(entry());
    log.add(
      entry({
        id: "r1-CONFIRM-1000",
        stage: "CONFIRM",
        firedAt: 2000,
        price: 101,
        note: "Đã xác nhận",
        payload: { rsi: 62, ok: true },
      }),
    );
    expect(log.markDelivered("r1-PRE-1000", ["popup", "telegram"])).toBe(true);
    expect(log.list()).toHaveLength(2);

    const db2 = await reopen();
    const restored = new SqlJsAlertLog(db2);
    const list = restored.list();
    expect(list).toHaveLength(2);
    expect(list[0]).toEqual({
      id: "r1-PRE-1000",
      ruleId: "r1",
      stage: "PRE",
      barTs: 1000,
      firedAt: 1500,
      price: 100,
      deliveredChannels: ["popup", "telegram"],
      symbol: "XAUUSD",
      side: "BUY",
      timeframe: "M9",
    });
    expect(list[1]?.note).toBe("Đã xác nhận");
    expect(list[1]?.payload).toEqual({ rsi: 62, ok: true });
    db.close();
    db2.close();
  });

  it("thong ke GD5 con nguyen sau khi mo lai (khong reset khi tat app)", async () => {
    const rule: AlertRule = {
      id: "r1",
      name: "Rule 1",
      enabled: true,
      symbol: "XAUUSD",
      timeframe: "M9",
      side: "BUY",
      leadTimeSec: 60,
      stabilitySec: 3,
      logic: "AND",
      conditions: [],
      channels: ["popup", "telegram"],
      cooldownBars: 1,
    };
    const { db, reopen } = await openMemoryBacked();
    const log = new SqlJsAlertLog(db);
    log.add(entry());
    log.add(entry({ id: "r1-CONFIRM-1000", stage: "CONFIRM", firedAt: 2000 }));
    log.add(entry({ id: "r1-PRE-2000", stage: "PRE", barTs: 2000, firedAt: 3000 }));
    log.add(entry({ id: "r1-CANCEL-2000", stage: "CANCEL", barTs: 2000, firedAt: 4000 }));
    log.markDelivered("r1-CONFIRM-1000", ["popup", "telegram"]);
    const before = computeAlertStats(log.list(), [rule]);

    const db2 = await reopen();
    const restored = new SqlJsAlertLog(db2);
    const after = computeAlertStats(restored.list(), [rule]);
    expect(after).toEqual(before);
    expect(after.total).toBe(4);
    expect(after.byStage).toEqual({ pre: 2, confirmed: 1, cancelled: 1 });
    expect(after.cancelRate).toBe(50);
    expect(after.confirmRate).toBe(50);
    expect(after.byChannel.find((c) => c.channel === "telegram")?.delivered).toBe(1);
    db.close();
    db2.close();
  });

  it("loadAlertEntries doc truc tiep tu DB theo thu tu ghi", async () => {
    const { db } = await openMemoryBacked();
    const log = new SqlJsAlertLog(db);
    log.add(entry());
    log.add(entry({ id: "r1-CONFIRM-1000", stage: "CONFIRM" }));
    const rows = loadAlertEntries(db);
    expect(rows.map((e) => e.id)).toEqual(["r1-PRE-1000", "r1-CONFIRM-1000"]);
    db.close();
  });

  it("migration tu AlertLog bo nho: du lieu cu sang het, mo lai van con", async () => {
    const { db, reopen } = await openMemoryBacked();
    const mem = new AlertLog();
    mem.add(entry());
    mem.add(entry({ id: "r1-CONFIRM-1000", stage: "CONFIRM" }));
    const target = new SqlJsAlertLog(db);
    expect(migrateAlertLog(mem, target)).toBe(2);
    const db2 = await reopen();
    expect(new SqlJsAlertLog(db2).list()).toHaveLength(2);
    db.close();
    db2.close();
  });

  it("loi ghi DB khong lam hong add/markDelivered (entry van o bo nho)", async () => {
    const sqlJs = await sqlJsPromise;
    const db = createSqlJsDb(sqlJs);
    const errors: unknown[] = [];
    const log = new SqlJsAlertLog(db, { onPersistError: (e) => errors.push(e) });
    // Lam hong bang: xoa bang de INSERT that bai.
    db.exec(`DROP TABLE alert_events`);
    const saved = log.add(entry());
    expect(saved.id).toBe("r1-PRE-1000");
    expect(log.list()).toHaveLength(1);
    expect(errors.length).toBeGreaterThan(0);
    expect(log.markDelivered("r1-PRE-1000", ["popup"])).toBe(true);
    expect(log.list()[0]?.deliveredChannels).toEqual(["popup"]);
    db.close();
  });

  it("mo lai file that tren dia: entry con nguyen sau dong/mo", async () => {
    const dir = mkdtempSync(join(tmpdir(), "goldpulse-sqlite-"));
    const path = join(dir, "goldpulse.db");
    const sqlJs = await sqlJsPromise;
    const { writeFileSync, readFileSync, existsSync } = await import("node:fs");
    const db = createSqlJsDb(sqlJs, null, (b) => {
      writeFileSync(path, b);
    });
    const log = new SqlJsAlertLog(db);
    log.add(entry());
    expect(existsSync(path)).toBe(true);
    db.close();
    const db2 = createSqlJsDb(sqlJs, new Uint8Array(readFileSync(path)));
    expect(new SqlJsAlertLog(db2).list()).toHaveLength(1);
    db2.close();
  });
});
