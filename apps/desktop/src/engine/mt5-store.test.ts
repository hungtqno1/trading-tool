/**
 * Mt5Store — S3 PR C (§8.2): 4 bang (mt5_accounts, mt5_symbol_map,
 * live_unlocks, mt5_settings) qua CREATE TABLE IF NOT EXISTS, khong
 * migration moi. Test ca SqlJs (ben) + InMemory (test/web).
 */
import { describe, expect, it } from "vitest";
import { createSqlJsDb, loadSqlJs, type SqlJsDb } from "@goldpulse/core";
import {
  InMemoryMt5Store,
  SqlJsMt5Store,
  mt5AccountId,
  type LiveUnlockRow,
  type Mt5Store,
  type Mt5SymbolMapRow,
} from "./mt5-store.js";

const sqlJsPromise = loadSqlJs();

async function openDb(): Promise<SqlJsDb> {
  const sqlJs = await sqlJsPromise;
  return createSqlJsDb(sqlJs, null, () => undefined);
}

function account(overrides: Partial<{ login: number; server: string }> = {}) {
  const login = overrides.login ?? 123456;
  const server = overrides.server ?? "MetaQuotes-Demo";
  return {
    id: mt5AccountId(login, server),
    login,
    server,
    broker: "MetaQuotes",
    isDemo: true,
    tradeMode: 0,
    eaPort: 17342,
    eaVersionLastSeen: "1.0.0",
  };
}

function mapRow(overrides: Partial<Mt5SymbolMapRow> = {}): Mt5SymbolMapRow {
  return {
    goldpulseSymbol: "XAUUSD",
    brokerSymbol: "XAUUSD.r",
    accountId: mt5AccountId(123456, "MetaQuotes-Demo"),
    tickSize: 0.01,
    tickValue: 1,
    contractSize: 100,
    volumeMin: 0.01,
    volumeMax: 10,
    volumeStep: 0.01,
    digits: 2,
    point: 0.01,
    stopsLevel: 30,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function unlockRow(overrides: Partial<LiveUnlockRow> = {}): LiveUnlockRow {
  return {
    accountId: mt5AccountId(123456, "MetaQuotes-Demo"),
    unlockedAt: 1_700_000_000_000,
    disclaimerAt: 1_700_000_000_000,
    disclaimerVersion: "1.0",
    paperFilledAtUnlock: 5,
    unlockedBy: "user",
    revokedAt: null,
    revokeReason: null,
    ...overrides,
  };
}

/** Kiem tra hanh vi chung cua ca 2 implement (SqlJs + InMemory). */
function checkCommonBehaviors(makeStore: () => Mt5Store): void {
  it("account: upsert insert + update giu createdAt, doi updatedAt", () => {
    const store = makeStore();
    const first = store.upsertAccount(account(), 1000);
    expect(first.createdAt).toBe(1000);
    expect(first.updatedAt).toBe(1000);
    const second = store.upsertAccount({ ...account(), eaPort: 17343 }, 2000);
    expect(second.createdAt).toBe(1000);
    expect(second.updatedAt).toBe(2000);
    expect(second.eaPort).toBe(17343);
    expect(store.getAccount(account().id)?.broker).toBe("MetaQuotes");
    expect(store.getAccount("khong-co@x")).toBeNull();
  });

  it("symbol map: theo account — login khac thi map cu khong dung", () => {
    const store = makeStore();
    store.setSymbolMap(mapRow());
    expect(
      store.getSymbolMap("XAUUSD", mt5AccountId(123456, "MetaQuotes-Demo"))?.brokerSymbol,
    ).toBe("XAUUSD.r");
    // Cung symbol, account khac (login khac) -> khong thay map cu.
    expect(store.getSymbolMap("XAUUSD", mt5AccountId(999999, "MetaQuotes-Demo"))).toBeNull();
    expect(store.listSymbolMaps(mt5AccountId(123456, "MetaQuotes-Demo"))).toHaveLength(1);
    expect(store.listSymbolMaps(mt5AccountId(999999, "MetaQuotes-Demo"))).toHaveLength(0);
    store.deleteSymbolMap("XAUUSD", mt5AccountId(123456, "MetaQuotes-Demo"));
    expect(store.getSymbolMap("XAUUSD", mt5AccountId(123456, "MetaQuotes-Demo"))).toBeNull();
  });

  it("unlock: save/get/revoke (revoke giu unlocked_at, chi set revoked_at + ly do)", () => {
    const store = makeStore();
    expect(store.getUnlock(mt5AccountId(123456, "MetaQuotes-Demo"))).toBeNull();
    store.saveUnlock(unlockRow());
    const saved = store.getUnlock(mt5AccountId(123456, "MetaQuotes-Demo"));
    expect(saved?.disclaimerVersion).toBe("1.0");
    expect(saved?.revokedAt).toBeNull();
    store.revokeUnlock(mt5AccountId(123456, "MetaQuotes-Demo"), 2_000_000_000_000, "Thu hoi tay");
    const revoked = store.getUnlock(mt5AccountId(123456, "MetaQuotes-Demo"));
    expect(revoked?.revokedAt).toBe(2_000_000_000_000);
    expect(revoked?.revokeReason).toBe("Thu hoi tay");
    expect(revoked?.unlockedAt).toBe(1_700_000_000_000);
  });

  it("settings: get/set mode + live_account (MT5-12)", () => {
    const store = makeStore();
    expect(store.getSetting("mode")).toBeNull();
    store.setSetting("mode", "LIVE");
    store.setSetting("live_account", mt5AccountId(123456, "MetaQuotes-Demo"));
    expect(store.getSetting("mode")).toBe("LIVE");
    expect(store.getSetting("live_account")).toBe(mt5AccountId(123456, "MetaQuotes-Demo"));
  });

  it("tradeMode/isDemo (delta is_demo, §5.1): null round-trip, 2 -> false", () => {
    const store = makeStore();
    // Chua biet: isDemo null + tradeMode null luu/doc dung NULL.
    const unknown = store.upsertAccount({ ...account(), isDemo: null, tradeMode: null }, 1000);
    expect(unknown.isDemo).toBeNull();
    expect(unknown.tradeMode).toBeNull();
    expect(store.getAccount(account().id)?.isDemo).toBeNull();
    expect(store.getAccount(account().id)?.tradeMode).toBeNull();
    // Tien that: tradeMode 2 -> isDemo false.
    const real = store.upsertAccount({ ...account(), isDemo: false, tradeMode: 2 }, 2000);
    expect(real.isDemo).toBe(false);
    expect(real.tradeMode).toBe(2);
    expect(store.getAccount(account().id)?.isDemo).toBe(false);
    // Contest: tradeMode 1 -> isDemo true.
    const contest = store.upsertAccount({ ...account(), isDemo: true, tradeMode: 1 }, 3000);
    expect(contest.isDemo).toBe(true);
    expect(contest.tradeMode).toBe(1);
  });
}

describe("SqlJsMt5Store", () => {
  it("tao 4 bang + du lieu ben qua mo lai DB", async () => {
    const db = await openDb();
    const store = new SqlJsMt5Store(db);
    const tables = db.all(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'mt5_%' OR name = 'live_unlocks'",
    );
    const names = tables.map((t) => t["name"]);
    expect(names).toContain("mt5_accounts");
    expect(names).toContain("mt5_symbol_map");
    expect(names).toContain("live_unlocks");
    expect(names).toContain("mt5_settings");
    store.upsertAccount(account(), 1000);
    store.setSymbolMap(mapRow());
    store.saveUnlock(unlockRow());
    store.setSetting("mode", "PAPER");
    // Mo lai tren cung db: du lieu con, khong seed de.
    const store2 = new SqlJsMt5Store(db);
    expect(store2.getAccount(account().id)?.login).toBe(123456);
    expect(store2.getSymbolMap("XAUUSD", account().id)?.brokerSymbol).toBe("XAUUSD.r");
    expect(store2.getUnlock(account().id)?.disclaimerVersion).toBe("1.0");
    expect(store2.getSetting("mode")).toBe("PAPER");
  });

  it("DB cu (PR C truoc delta): ensureSchema them cot trade_mode (ALTER co PRAGMA)", async () => {
    const db = await openDb();
    // Tao bang theo schema CU: is_demo NOT NULL DEFAULT 1, chua co trade_mode.
    db.exec(`
      CREATE TABLE mt5_accounts (
        id TEXT PRIMARY KEY,
        login INTEGER NOT NULL,
        server TEXT NOT NULL,
        broker TEXT,
        is_demo INTEGER NOT NULL DEFAULT 1,
        ea_port INTEGER NOT NULL DEFAULT 17342,
        ea_version_last_seen TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
    db.run(
      "INSERT INTO mt5_accounts (id, login, server, broker, is_demo, ea_port, ea_version_last_seen, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [account().id, 123456, "MetaQuotes-Demo", "MetaQuotes", 1, 17342, "1.0.0", 1000, 1000],
    );
    const store = new SqlJsMt5Store(db);
    const cols = db.all("PRAGMA table_info(mt5_accounts)");
    expect(cols.some((c) => c["name"] === "trade_mode")).toBe(true);
    // Dong cu doc duoc: tradeMode null (chua biet), isDemo true (gia tri cu giu nguyen).
    const row = store.getAccount(account().id);
    expect(row?.tradeMode).toBeNull();
    expect(row?.isDemo).toBe(true);
  });
});

describe("SqlJsMt5Store — hanh vi chung (async setup)", () => {
  it("account: upsert insert + update giu createdAt", async () => {
    const store = new SqlJsMt5Store(await openDb());
    const first = store.upsertAccount(account(), 1000);
    expect(first.createdAt).toBe(1000);
    const second = store.upsertAccount({ ...account(), eaPort: 17343 }, 2000);
    expect(second.createdAt).toBe(1000);
    expect(second.updatedAt).toBe(2000);
    expect(second.eaPort).toBe(17343);
  });

  it("symbol map theo account; unlock save/revoke; settings", async () => {
    const store = new SqlJsMt5Store(await openDb());
    store.setSymbolMap(mapRow());
    expect(store.getSymbolMap("XAUUSD", mt5AccountId(999999, "MetaQuotes-Demo"))).toBeNull();
    store.saveUnlock(unlockRow());
    store.revokeUnlock(mt5AccountId(123456, "MetaQuotes-Demo"), 2000, "Thu hoi tay");
    expect(store.getUnlock(mt5AccountId(123456, "MetaQuotes-Demo"))?.revokeReason).toBe(
      "Thu hoi tay",
    );
    store.setSetting("mode", "LIVE");
    expect(store.getSetting("mode")).toBe("LIVE");
  });

  it("tradeMode/isDemo null luu duoc NULL tren SqlJs (delta is_demo, §5.1)", async () => {
    const store = new SqlJsMt5Store(await openDb());
    const row = store.upsertAccount({ ...account(), isDemo: null, tradeMode: null }, 1000);
    expect(row.isDemo).toBeNull();
    expect(row.tradeMode).toBeNull();
    expect(store.getAccount(account().id)?.isDemo).toBeNull();
    expect(store.getAccount(account().id)?.tradeMode).toBeNull();
  });
});

describe("InMemoryMt5Store", () => {
  checkCommonBehaviors(() => new InMemoryMt5Store());
});
