import { describe, expect, it } from "vitest";
import { createSqlJsDb, loadSqlJs } from "./sqlite-db.js";
import { SqlJsCandleStore, SqlJsCreditUsageStore } from "./sqlite-candle-store.js";
import { migrateToLatest } from "./sqlite-migrations.js";

const sqlJsPromise = loadSqlJs();

async function openStore(): Promise<SqlJsCandleStore> {
  const sqlJs = await sqlJsPromise;
  const db = createSqlJsDb(sqlJs);
  return new SqlJsCandleStore(db);
}

/**
 * V11-3 §3.2 (L-07): luu / doc / prune credit theo ngay tren SQLite
 * that (sql.js). Phuong thuc tu tao bang khi chua co — giong
 * contract_specs (ensure*Schema), khong doi migrateToLatest.
 */
describe("SqlJsCandleStore — credit usage theo ngay (V11-3 §3.2, L-07)", () => {
  it("save + load theo provider + ngay; chua co thi 0", async () => {
    const store = await openStore();
    expect(store.loadCreditUsage("twelvedata", "2026-12-02")).toBe(0);
    store.saveCreditUsage("twelvedata", "2026-12-02", 42);
    expect(store.loadCreditUsage("twelvedata", "2026-12-02")).toBe(42);
    expect(store.loadCreditUsage("twelvedata", "2026-12-01")).toBe(0);
    expect(store.loadCreditUsage("alltick", "2026-12-02")).toBe(0);
  });

  it("save ghi de (INSERT OR REPLACE), khong tao dong trung", async () => {
    const store = await openStore();
    store.saveCreditUsage("twelvedata", "2026-12-02", 6);
    store.saveCreditUsage("twelvedata", "2026-12-02", 7);
    expect(store.loadCreditUsage("twelvedata", "2026-12-02")).toBe(7);
  });

  it("mo lai store moi tren cung DB: gia tri con nguyen (khoi dong lai app)", async () => {
    const sqlJs = await sqlJsPromise;
    const db = createSqlJsDb(sqlJs);
    const first = new SqlJsCandleStore(db);
    first.saveCreditUsage("twelvedata", "2026-12-02", 480);
    const second = new SqlJsCandleStore(db);
    expect(second.loadCreditUsage("twelvedata", "2026-12-02")).toBe(480);
  });

  it("pruneCreditUsage: xoa ngay cu hon cutoff, giu ngay moi, tra so dong xoa", async () => {
    const store = await openStore();
    store.saveCreditUsage("twelvedata", "2026-11-01", 10);
    store.saveCreditUsage("twelvedata", "2026-11-02", 20);
    store.saveCreditUsage("twelvedata", "2026-12-02", 30);
    // Giu 30 ngay: cutoff = 2026-11-02 (xoa < 2026-11-02).
    expect(store.pruneCreditUsage("2026-11-02")).toBe(1);
    expect(store.loadCreditUsage("twelvedata", "2026-11-01")).toBe(0);
    expect(store.loadCreditUsage("twelvedata", "2026-11-02")).toBe(20);
    expect(store.loadCreditUsage("twelvedata", "2026-12-02")).toBe(30);
    expect(store.pruneCreditUsage("2026-11-02")).toBe(0);
  });

  it("clearCreditUsage xoa het; phuong thuc dung duoc tren DB da migrateToLatest", async () => {
    const sqlJs = await sqlJsPromise;
    const db = createSqlJsDb(sqlJs);
    const result = migrateToLatest(db);
    expect(result.toVersion).toBe(5); // V11-4b: migration v5 (risk_accounts + risk_config_log)
    const store = new SqlJsCandleStore(db);
    store.saveCreditUsage("twelvedata", "2026-12-02", 5);
    store.clearCreditUsage();
    expect(store.loadCreditUsage("twelvedata", "2026-12-02")).toBe(0);
  });
});

describe("SqlJsCreditUsageStore — adapter CreditUsageStore (V11-3 §3.2)", () => {
  it("load/save/clear chuyen tiep dung xuong SqlJsCandleStore", async () => {
    const store = await openStore();
    const adapter = new SqlJsCreditUsageStore(store);
    expect(adapter.load("twelvedata", "2026-12-02")).toBe(0);
    adapter.save("twelvedata", "2026-12-02", 12);
    expect(adapter.load("twelvedata", "2026-12-02")).toBe(12);
    expect(store.loadCreditUsage("twelvedata", "2026-12-02")).toBe(12);
    adapter.clear();
    expect(adapter.load("twelvedata", "2026-12-02")).toBe(0);
  });
});
