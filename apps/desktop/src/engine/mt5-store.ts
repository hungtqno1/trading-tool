/**
 * Mt5Store — kho ben cho S3 (ADR-0052 §8.1/§8.2, PR C buoc 5–6).
 *
 * KHONG migration moi: bang tao bang `CREATE TABLE IF NOT EXISTS`
 * trong `ensureMt5Schema()` (mau GD8) — chay lai an toan tren DB cu.
 * - `mt5_accounts`: tai khoan MT5 da thay (id = login@server).
 * - `mt5_symbol_map`: map symbol GoldPulse -> broker symbol, THEO
 *   account (login HELLO khac thi map cu khong dung).
 * - `live_unlocks`: mo khoa live theo account (disclaimer_version...).
 * - `mt5_settings`: key-value (mode PAPER/LIVE + live_account) — §5.2
 *   mode persist trong SQLite de khoi dong lai giu nguyen (MT5-12).
 *
 * Ban SqlJs dung tren DB goc cua app (sqlite-store.ts truyen db);
 * ban InMemory dung cho test + fallback web.
 */

import type { SqlJsDb, SqlRow, SqlValue } from "@goldpulse/core";

/** Id tai khoan MT5: login@server (khoa chinh, §8.2). */
export function mt5AccountId(login: number, server: string): string {
  return `${login}@${server}`;
}

/** Khoa setting che do giao dich hien tai (PAPER/LIVE). */
export const MT5_SETTING_MODE = "mode";
/** Khoa setting account live dang chon (mt5AccountId). */
export const MT5_SETTING_LIVE_ACCOUNT = "live_account";

export interface Mt5AccountRow {
  id: string;
  login: number;
  server: string;
  broker: string | null;
  /**
   * Demo/contest (true) hay tien that (false) — NULL = chua biet.
   * Fail-closed (delta is_demo, R3 07/12, ADR-0052 §5.1): chi
   * isDemo === true moi mo khoa; NULL chan mo khoa. Nguon duy nhat
   * la tradeMode tho tu EA (HELLO + GET_ACCOUNT).
   */
  isDemo: boolean | null;
  /**
   * So nguyen tho ACCOUNT_TRADE_MODE (0 DEMO / 1 CONTEST / 2 REAL),
   * NULL = chua biet (EA cu khong tra tradeMode). Nguon cho isDemo.
   */
  tradeMode: number | null;
  eaPort: number;
  eaVersionLastSeen: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface Mt5SymbolMapRow {
  goldpulseSymbol: string;
  brokerSymbol: string;
  accountId: string;
  tickSize: number;
  tickValue: number;
  contractSize: number;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  digits: number;
  /**
   * Buoc gia nho nhat (SYMBOL_POINT) — them so voi §8.2 de kiem
   * stopsLevel (khoang cach toi thieu = stopsLevel * point); EA tra
   * ca point lan tickSize (§2.2 SymbolSpecPayload).
   */
  point: number;
  stopsLevel: number;
  updatedAt: number;
}

export interface LiveUnlockRow {
  accountId: string;
  unlockedAt: number;
  disclaimerAt: number;
  disclaimerVersion: string;
  paperFilledAtUnlock: number;
  unlockedBy: "user" | "admin";
  revokedAt: number | null;
  revokeReason: string | null;
}

export interface Mt5Store {
  ensureSchema(): void;
  upsertAccount(
    account: Omit<Mt5AccountRow, "createdAt" | "updatedAt">,
    nowMs?: number,
  ): Mt5AccountRow;
  getAccount(accountId: string): Mt5AccountRow | null;
  listAccounts(): Mt5AccountRow[];
  setSymbolMap(row: Mt5SymbolMapRow): void;
  getSymbolMap(goldpulseSymbol: string, accountId: string): Mt5SymbolMapRow | null;
  listSymbolMaps(accountId: string): Mt5SymbolMapRow[];
  deleteSymbolMap(goldpulseSymbol: string, accountId: string): void;
  saveUnlock(row: LiveUnlockRow): void;
  getUnlock(accountId: string): LiveUnlockRow | null;
  revokeUnlock(accountId: string, revokedAt: number, reason: string): void;
  getSetting(key: string): string | null;
  setSetting(key: string, value: string): void;
}

export const MT5_SCHEMA = `
CREATE TABLE IF NOT EXISTS mt5_accounts (
  id TEXT PRIMARY KEY,
  login INTEGER NOT NULL,
  server TEXT NOT NULL,
  broker TEXT,
  is_demo INTEGER,
  trade_mode INTEGER,
  ea_port INTEGER NOT NULL DEFAULT 17342,
  ea_version_last_seen TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mt5_symbol_map (
  goldpulse_symbol TEXT NOT NULL,
  broker_symbol TEXT NOT NULL,
  account_id TEXT NOT NULL,
  tick_size REAL NOT NULL,
  tick_value REAL NOT NULL,
  contract_size REAL NOT NULL,
  volume_min REAL NOT NULL,
  volume_max REAL NOT NULL,
  volume_step REAL NOT NULL,
  digits INTEGER NOT NULL,
  point REAL NOT NULL,
  stops_level INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (goldpulse_symbol, account_id)
);
CREATE TABLE IF NOT EXISTS live_unlocks (
  account_id TEXT PRIMARY KEY,
  unlocked_at INTEGER NOT NULL,
  disclaimer_at INTEGER NOT NULL,
  disclaimer_version TEXT NOT NULL,
  paper_filled_at_unlock INTEGER NOT NULL,
  unlocked_by TEXT NOT NULL,
  revoked_at INTEGER,
  revoke_reason TEXT
);
CREATE TABLE IF NOT EXISTS mt5_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

/**
 * Tao schema MT5 neu chua co (GD8 pattern — chay lai an toan).
 * Delta is_demo (R3 07/12): DB cu (tao boi PR C truoc delta) chua
 * co cot trade_mode -> them bang ALTER co kiem PRAGMA (tien le
 * Q-02). Luu y: doi constraint is_demo (bo NOT NULL DEFAULT 1)
 * chi ap dung cho DB tao moi (CREATE TABLE) — SQLite khong ALTER
 * duoc constraint cot cu; PR C chua merge nen chua co DB production
 * nao mang schema cu (DB dev cu co the xoa/tai tao).
 */
export function ensureMt5Schema(db: SqlJsDb): void {
  db.exec(MT5_SCHEMA);
  const cols = db.all("PRAGMA table_info(mt5_accounts)");
  const hasTradeMode = cols.some(
    (c) => typeof c["name"] === "string" && c["name"] === "trade_mode",
  );
  if (!hasTradeMode) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN trade_mode INTEGER");
  }
}

function asStr(value: SqlValue | undefined, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNum(value: SqlValue | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asNumOrNull(value: SqlValue | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function accountFromRow(row: SqlRow): Mt5AccountRow {
  // is_demo NULL = chua biet (fail-closed) — KHONG default 1 nhu cu.
  const isDemoRaw = row["is_demo"];
  return {
    id: asStr(row["id"]),
    login: asNum(row["login"], 0),
    server: asStr(row["server"]),
    broker: typeof row["broker"] === "string" ? row["broker"] : null,
    isDemo: isDemoRaw === null || isDemoRaw === undefined ? null : asNum(isDemoRaw, 0) !== 0,
    tradeMode: asNumOrNull(row["trade_mode"]),
    eaPort: asNum(row["ea_port"], 17342),
    eaVersionLastSeen:
      typeof row["ea_version_last_seen"] === "string" ? row["ea_version_last_seen"] : null,
    createdAt: asNum(row["created_at"], 0),
    updatedAt: asNum(row["updated_at"], 0),
  };
}

function symbolMapFromRow(row: SqlRow): Mt5SymbolMapRow {
  return {
    goldpulseSymbol: asStr(row["goldpulse_symbol"]),
    brokerSymbol: asStr(row["broker_symbol"]),
    accountId: asStr(row["account_id"]),
    tickSize: asNum(row["tick_size"], 0),
    tickValue: asNum(row["tick_value"], 0),
    contractSize: asNum(row["contract_size"], 0),
    volumeMin: asNum(row["volume_min"], 0),
    volumeMax: asNum(row["volume_max"], 0),
    volumeStep: asNum(row["volume_step"], 0),
    digits: asNum(row["digits"], 0),
    point: asNum(row["point"], 0),
    stopsLevel: asNum(row["stops_level"], 0),
    updatedAt: asNum(row["updated_at"], 0),
  };
}

function unlockFromRow(row: SqlRow): LiveUnlockRow {
  return {
    accountId: asStr(row["account_id"]),
    unlockedAt: asNum(row["unlocked_at"], 0),
    disclaimerAt: asNum(row["disclaimer_at"], 0),
    disclaimerVersion: asStr(row["disclaimer_version"]),
    paperFilledAtUnlock: asNum(row["paper_filled_at_unlock"], 0),
    unlockedBy: asStr(row["unlocked_by"]) === "admin" ? "admin" : "user",
    revokedAt: asNumOrNull(row["revoked_at"]),
    revokeReason: typeof row["revoke_reason"] === "string" ? row["revoke_reason"] : null,
  };
}

/* ------------------------------------------------------------------ */
/* SqlJsMt5Store                                                       */
/* ------------------------------------------------------------------ */

export class SqlJsMt5Store implements Mt5Store {
  constructor(private readonly db: SqlJsDb) {
    this.ensureSchema();
  }

  ensureSchema(): void {
    ensureMt5Schema(this.db);
  }

  upsertAccount(
    account: Omit<Mt5AccountRow, "createdAt" | "updatedAt">,
    nowMs: number = Date.now(),
  ): Mt5AccountRow {
    const existing = this.getAccount(account.id);
    // isDemo null -> ghi NULL (chua biet, chan mo khoa); khong default demo.
    const isDemoDb = account.isDemo === null ? null : account.isDemo ? 1 : 0;
    if (existing === null) {
      this.db.run(
        `INSERT INTO mt5_accounts
         (id, login, server, broker, is_demo, trade_mode, ea_port, ea_version_last_seen, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          account.id,
          account.login,
          account.server,
          account.broker,
          isDemoDb,
          account.tradeMode,
          account.eaPort,
          account.eaVersionLastSeen,
          nowMs,
          nowMs,
        ],
      );
      return { ...account, createdAt: nowMs, updatedAt: nowMs };
    }
    this.db.run(
      `UPDATE mt5_accounts SET login = ?, server = ?, broker = ?, is_demo = ?, trade_mode = ?,
       ea_port = ?, ea_version_last_seen = ?, updated_at = ? WHERE id = ?`,
      [
        account.login,
        account.server,
        account.broker,
        isDemoDb,
        account.tradeMode,
        account.eaPort,
        account.eaVersionLastSeen,
        nowMs,
        account.id,
      ],
    );
    return { ...account, createdAt: existing.createdAt, updatedAt: nowMs };
  }

  getAccount(accountId: string): Mt5AccountRow | null {
    const row = this.db.get("SELECT * FROM mt5_accounts WHERE id = ?", [accountId]);
    return row === null ? null : accountFromRow(row);
  }

  listAccounts(): Mt5AccountRow[] {
    return this.db.all("SELECT * FROM mt5_accounts ORDER BY updated_at DESC").map(accountFromRow);
  }

  setSymbolMap(row: Mt5SymbolMapRow): void {
    this.db.run(
      `INSERT OR REPLACE INTO mt5_symbol_map
       (goldpulse_symbol, broker_symbol, account_id, tick_size, tick_value,
        contract_size, volume_min, volume_max, volume_step, digits, point,
        stops_level, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.goldpulseSymbol,
        row.brokerSymbol,
        row.accountId,
        row.tickSize,
        row.tickValue,
        row.contractSize,
        row.volumeMin,
        row.volumeMax,
        row.volumeStep,
        row.digits,
        row.point,
        row.stopsLevel,
        row.updatedAt,
      ],
    );
  }

  getSymbolMap(goldpulseSymbol: string, accountId: string): Mt5SymbolMapRow | null {
    const row = this.db.get(
      "SELECT * FROM mt5_symbol_map WHERE goldpulse_symbol = ? AND account_id = ?",
      [goldpulseSymbol, accountId],
    );
    return row === null ? null : symbolMapFromRow(row);
  }

  listSymbolMaps(accountId: string): Mt5SymbolMapRow[] {
    return this.db
      .all("SELECT * FROM mt5_symbol_map WHERE account_id = ? ORDER BY goldpulse_symbol", [
        accountId,
      ])
      .map(symbolMapFromRow);
  }

  deleteSymbolMap(goldpulseSymbol: string, accountId: string): void {
    this.db.run("DELETE FROM mt5_symbol_map WHERE goldpulse_symbol = ? AND account_id = ?", [
      goldpulseSymbol,
      accountId,
    ]);
  }

  saveUnlock(row: LiveUnlockRow): void {
    this.db.run(
      `INSERT OR REPLACE INTO live_unlocks
       (account_id, unlocked_at, disclaimer_at, disclaimer_version,
        paper_filled_at_unlock, unlocked_by, revoked_at, revoke_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.accountId,
        row.unlockedAt,
        row.disclaimerAt,
        row.disclaimerVersion,
        row.paperFilledAtUnlock,
        row.unlockedBy,
        row.revokedAt,
        row.revokeReason,
      ],
    );
  }

  getUnlock(accountId: string): LiveUnlockRow | null {
    const row = this.db.get("SELECT * FROM live_unlocks WHERE account_id = ?", [accountId]);
    return row === null ? null : unlockFromRow(row);
  }

  revokeUnlock(accountId: string, revokedAt: number, reason: string): void {
    this.db.run("UPDATE live_unlocks SET revoked_at = ?, revoke_reason = ? WHERE account_id = ?", [
      revokedAt,
      reason,
      accountId,
    ]);
  }

  getSetting(key: string): string | null {
    const row = this.db.get("SELECT value FROM mt5_settings WHERE key = ?", [key]);
    return row === null || typeof row["value"] !== "string" ? null : row["value"];
  }

  setSetting(key: string, value: string): void {
    this.db.run("INSERT OR REPLACE INTO mt5_settings (key, value) VALUES (?, ?)", [key, value]);
  }
}

/* ------------------------------------------------------------------ */
/* InMemoryMt5Store — test + fallback web                              */
/* ------------------------------------------------------------------ */

export class InMemoryMt5Store implements Mt5Store {
  private readonly accounts = new Map<string, Mt5AccountRow>();
  private readonly maps = new Map<string, Mt5SymbolMapRow>();
  private readonly unlocks = new Map<string, LiveUnlockRow>();
  private readonly settings = new Map<string, string>();

  ensureSchema(): void {
    // Bo nho khong can DDL.
  }

  upsertAccount(
    account: Omit<Mt5AccountRow, "createdAt" | "updatedAt">,
    nowMs: number = Date.now(),
  ): Mt5AccountRow {
    const existing = this.accounts.get(account.id);
    const row: Mt5AccountRow =
      existing === undefined
        ? { ...account, createdAt: nowMs, updatedAt: nowMs }
        : { ...account, createdAt: existing.createdAt, updatedAt: nowMs };
    this.accounts.set(account.id, row);
    return { ...row };
  }

  getAccount(accountId: string): Mt5AccountRow | null {
    const row = this.accounts.get(accountId);
    return row === undefined ? null : { ...row };
  }

  listAccounts(): Mt5AccountRow[] {
    return [...this.accounts.values()]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((r) => ({ ...r }));
  }

  setSymbolMap(row: Mt5SymbolMapRow): void {
    this.maps.set(`${row.goldpulseSymbol}|${row.accountId}`, { ...row });
  }

  getSymbolMap(goldpulseSymbol: string, accountId: string): Mt5SymbolMapRow | null {
    const row = this.maps.get(`${goldpulseSymbol}|${accountId}`);
    return row === undefined ? null : { ...row };
  }

  listSymbolMaps(accountId: string): Mt5SymbolMapRow[] {
    return [...this.maps.values()]
      .filter((r) => r.accountId === accountId)
      .sort((a, b) => (a.goldpulseSymbol < b.goldpulseSymbol ? -1 : 1))
      .map((r) => ({ ...r }));
  }

  deleteSymbolMap(goldpulseSymbol: string, accountId: string): void {
    this.maps.delete(`${goldpulseSymbol}|${accountId}`);
  }

  saveUnlock(row: LiveUnlockRow): void {
    this.unlocks.set(row.accountId, { ...row });
  }

  getUnlock(accountId: string): LiveUnlockRow | null {
    const row = this.unlocks.get(accountId);
    return row === undefined ? null : { ...row };
  }

  revokeUnlock(accountId: string, revokedAt: number, reason: string): void {
    const row = this.unlocks.get(accountId);
    if (row === undefined) return;
    this.unlocks.set(accountId, { ...row, revokedAt, revokeReason: reason });
  }

  getSetting(key: string): string | null {
    return this.settings.get(key) ?? null;
  }

  setSetting(key: string, value: string): void {
    this.settings.set(key, value);
  }
}
