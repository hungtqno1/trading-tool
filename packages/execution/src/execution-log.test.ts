import { describe, expect, it } from "vitest";
import { createSqlJsDb, loadSqlJs, type SqlJsDb } from "@goldpulse/core";
import { DEFAULT_RISK_POLICY_LIVE, DEFAULT_RISK_POLICY_PAPER } from "@goldpulse/risk";
import {
  MemoryExecutionLog,
  SqlJsExecutionLog,
  SqlKillSwitchStore,
  type ExecutionStore,
} from "./execution-log.js";
import type { ExecutionIntent, JournalTrade, Position } from "./types.js";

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

function intent(overrides: Partial<ExecutionIntent> = {}): ExecutionIntent {
  return {
    id: "gp-1-1",
    ruleId: "r1",
    alertEventId: "ev-1",
    symbol: "XAUUSD",
    side: "BUY",
    mode: "PAPER",
    state: "DRAFT",
    entryPrice: 3650,
    stopLoss: 3645,
    takeProfit: 3660,
    lot: 0.2,
    riskAmount: 100,
    riskPct: 0.01,
    retcode: null,
    brokerTicket: null,
    fillPrice: null,
    rejectCode: null,
    rejectReason: null,
    isPaper: true,
    isAdminTest: false,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function position(overrides: Partial<Position> = {}): Position {
  return {
    ticket: "paper-t1",
    clientOrderId: "gp-1-1",
    symbol: "XAUUSD",
    side: "BUY",
    volume: 0.2,
    priceOpen: 3650,
    priceCurrent: 3651,
    stopLoss: 3645,
    takeProfit: 3660,
    profit: 20,
    magic: 20261130,
    isPaper: true,
    isExternal: false,
    openedAt: 2000,
    closedAt: null,
    updatedAt: 2000,
    ...overrides,
  };
}

function journalTrade(overrides: Partial<JournalTrade> = {}): JournalTrade {
  return {
    id: "jt-1",
    clientOrderId: "gp-1-1",
    ticket: "paper-t1",
    symbol: "XAUUSD",
    side: "BUY",
    entryTs: 2000,
    exitTs: 5000,
    entryPrice: 3650,
    exitPrice: 3652,
    volume: 0.2,
    pnl: 40,
    pnlR: 0.4,
    fees: 0,
    sl: 3645,
    tp: 3660,
    isPaper: true,
    isAdminTest: false,
    isExternal: false,
    ruleId: "r1",
    note: null,
    createdAt: 5000,
    ...overrides,
  };
}

describe("SqlJsExecutionLog — intents", () => {
  it("save/get/list + loc theo mode/state/symbol; INSERT OR REPLACE ghi de", async () => {
    const { db } = await openMemoryBacked();
    const log = new SqlJsExecutionLog(db);
    expect(log.getIntent("gp-1-1")).toBeNull();
    log.saveIntent(intent());
    log.saveIntent(intent({ id: "gp-2-1", mode: "LIVE", isPaper: false, state: "FILLED" }));
    log.saveIntent(intent({ id: "gp-3-1", symbol: "BTCUSDT", state: "REJECTED" }));

    expect(log.getIntent("gp-1-1")).toMatchObject({ ruleId: "r1", state: "DRAFT" });
    expect(log.listIntents()).toHaveLength(3);
    expect(log.listIntents({ mode: "PAPER" }).map((i) => i.id)).toEqual(["gp-1-1", "gp-3-1"]);
    expect(log.listIntents({ state: "FILLED" }).map((i) => i.id)).toEqual(["gp-2-1"]);
    expect(log.listIntents({ symbol: "BTCUSDT" }).map((i) => i.id)).toEqual(["gp-3-1"]);

    // Ghi de cung id: cap nhat state, khong them dong
    log.saveIntent(intent({ state: "SENDING", updatedAt: 2000 }));
    expect(log.listIntents()).toHaveLength(3);
    expect(log.getIntent("gp-1-1")?.state).toBe("SENDING");
  });

  it("du lieu ben vung qua dong/mo lai DB", async () => {
    const { db, reopen } = await openMemoryBacked();
    const log = new SqlJsExecutionLog(db);
    log.saveIntent(intent({ state: "FILLED", brokerTicket: "paper-t1", fillPrice: 3650.1 }));
    const db2 = await reopen();
    const log2 = new SqlJsExecutionLog(db2);
    expect(log2.getIntent("gp-1-1")).toMatchObject({
      state: "FILLED",
      brokerTicket: "paper-t1",
      fillPrice: 3650.1,
    });
  });
});

describe("SqlJsExecutionLog — order events (audit moi chuyen trang thai)", () => {
  it("log/list theo intent, giu thu tu ts", async () => {
    const { db } = await openMemoryBacked();
    const log = new SqlJsExecutionLog(db);
    const e1 = log.logOrderEvent({
      intentId: "gp-1-1",
      fromState: null,
      toState: "DRAFT",
      ts: 1000,
      reason: "alert confirm",
      actor: "user",
    });
    const e2 = log.logOrderEvent({
      intentId: "gp-1-1",
      fromState: "DRAFT",
      toState: "PENDING_RISK",
      ts: 1100,
      reason: null,
      actor: "risk-gate",
    });
    expect(e1.id).toMatch(/^ev-/);
    expect(e1.id).not.toBe(e2.id);
    const listed = log.listOrderEvents("gp-1-1");
    expect(listed.map((e) => e.toState)).toEqual(["DRAFT", "PENDING_RISK"]);
    expect(listed[0]?.fromState).toBeNull();
    expect(log.listOrderEvents("gp-khong-co")).toHaveLength(0);
  });
});

describe("SqlJsExecutionLog — positions + journal", () => {
  it("save/get/listOpenPositions (chi vi the chua dong, loc isPaper)", async () => {
    const { db } = await openMemoryBacked();
    const log = new SqlJsExecutionLog(db);
    log.savePosition(position());
    log.savePosition(position({ ticket: "paper-t2", symbol: "BTCUSDT", isPaper: false }));
    log.savePosition(position({ ticket: "paper-t3", closedAt: 9000, updatedAt: 9000, profit: 40 }));
    expect(log.getPosition("paper-t1")?.profit).toBe(20);
    expect(log.getPosition("paper-khong-co")).toBeNull();
    expect(log.listOpenPositions(true).map((p) => p.ticket)).toEqual(["paper-t1"]);
    expect(log.listOpenPositions(false).map((p) => p.ticket)).toEqual(["paper-t2"]);
    // Dong vi the -> khong con trong listOpen
    log.savePosition(position({ closedAt: 9500, updatedAt: 9500 }));
    expect(log.listOpenPositions(true)).toHaveLength(0);
  });

  it("save/list journal trades + loc isPaper/symbol", async () => {
    const { db } = await openMemoryBacked();
    const log = new SqlJsExecutionLog(db);
    log.saveJournalTrade(journalTrade());
    log.saveJournalTrade(journalTrade({ id: "jt-2", isPaper: false, symbol: "BTCUSDT" }));
    expect(log.listJournalTrades()).toHaveLength(2);
    expect(log.listJournalTrades({ isPaper: true }).map((t) => t.id)).toEqual(["jt-1"]);
    expect(log.listJournalTrades({ symbol: "BTCUSDT" }).map((t) => t.id)).toEqual(["jt-2"]);
  });
});

describe("SqlJsExecutionLog — risk policies (seed mac dinh)", () => {
  it("seed 2 policy mac dinh khi bang rong; get/save round-trip", async () => {
    const { db } = await openMemoryBacked();
    const log = new SqlJsExecutionLog(db);
    expect(log.getRiskPolicy("PAPER")).toEqual(DEFAULT_RISK_POLICY_PAPER);
    expect(log.getRiskPolicy("LIVE")).toEqual(DEFAULT_RISK_POLICY_LIVE);

    // Mo lai DB: khong seed de (giu policy nguoi dung da sua)
    const edited = { ...DEFAULT_RISK_POLICY_PAPER, riskPct: 0.02 };
    log.saveRiskPolicy(edited);
    const log2 = new SqlJsExecutionLog(db);
    expect(log2.getRiskPolicy("PAPER")).toEqual(edited);
    expect(log2.getRiskPolicy("LIVE")).toEqual(DEFAULT_RISK_POLICY_LIVE);
  });

  it("allowedSymbols luu dang JSON va doc lai dung mang", async () => {
    const { db } = await openMemoryBacked();
    const log = new SqlJsExecutionLog(db);
    log.saveRiskPolicy({
      ...DEFAULT_RISK_POLICY_LIVE,
      allowedSymbols: ["XAUUSD"],
    });
    expect(log.getRiskPolicy("LIVE").allowedSymbols).toEqual(["XAUUSD"]);
  });

  it("getRiskPolicy throw khi dong policy bi xoa tay", async () => {
    const { db } = await openMemoryBacked();
    const log = new SqlJsExecutionLog(db);
    db.run("DELETE FROM risk_policies WHERE mode = ?", ["LIVE"]);
    expect(() => log.getRiskPolicy("LIVE")).toThrow("Không tìm thấy RiskPolicy");
  });

  it("pendingIncrease luu dang JSON va doc lai dung (round-trip, MT5-19)", async () => {
    const { db } = await openMemoryBacked();
    const log = new SqlJsExecutionLog(db);
    const withPending = {
      ...DEFAULT_RISK_POLICY_PAPER,
      pendingIncrease: { effectiveDay: "2026-12-01", dailyLossLimitPct: 0.05, maxOpenPositions: 5 },
    };
    log.saveRiskPolicy(withPending);
    expect(log.getRiskPolicy("PAPER")).toEqual(withPending);
    // Xoa pending -> null.
    log.saveRiskPolicy({ ...withPending, pendingIncrease: null });
    expect(log.getRiskPolicy("PAPER").pendingIncrease).toBeNull();
    expect(log.getRiskPolicy("PAPER").dailyLossLimitPct).toBe(0.02);
  });

  it("migration: DB cu (khong co cot pending_json) duoc them cot khi mo, du lieu cu nguyen ven", async () => {
    const { db } = await openMemoryBacked();
    // Tao bang theo schema CU (truoc MT5-19 fix) + 1 dong policy mac dinh.
    db.exec(`CREATE TABLE risk_policies (
      mode TEXT PRIMARY KEY,
      risk_pct REAL NOT NULL,
      daily_loss_limit_pct REAL NOT NULL,
      max_open_positions INTEGER NOT NULL,
      max_pending_intents INTEGER NOT NULL DEFAULT 1,
      max_lot REAL,
      news_pause_min INTEGER NOT NULL DEFAULT 15,
      allowed_symbols TEXT NOT NULL DEFAULT '["XAUUSD","XAGUSD","BTCUSDT","ETHUSDT"]',
      updated_at INTEGER NOT NULL
    );`);
    db.run(
      `INSERT INTO risk_policies
       (mode, risk_pct, daily_loss_limit_pct, max_open_positions,
        max_pending_intents, max_lot, news_pause_min, allowed_symbols, updated_at)
       VALUES ('PAPER', 0.01, 0.02, 3, 1, NULL, 15, '["XAUUSD","XAGUSD","BTCUSDT","ETHUSDT"]', 1000)`,
    );
    // Mo log: ensureExecutionSchema phai tu them cot pending_json (khong xoa bang).
    const log = new SqlJsExecutionLog(db);
    // Du lieu cu nguyen ven: riskPct 0,01 da luu GIU NGUYEN (khong bi ghi
    // de bang default moi 0,005 cua D-2 — D-2 chi doi default cho seed moi);
    // 2 cot moi V11-4b (NULL o DB cu) duoc dien mac dinh 0,02 / 0,10.
    expect(log.getRiskPolicy("PAPER")).toEqual({
      ...DEFAULT_RISK_POLICY_PAPER,
      riskPct: 0.01,
    });
    // Luu pending -> doc lai dung.
    log.saveRiskPolicy({
      ...DEFAULT_RISK_POLICY_PAPER,
      pendingIncrease: { effectiveDay: "2026-12-01", dailyLossLimitPct: 0.05 },
    });
    const readBack = log.getRiskPolicy("PAPER");
    expect(readBack.pendingIncrease).toEqual({
      effectiveDay: "2026-12-01",
      dailyLossLimitPct: 0.05,
    });
    expect(readBack.dailyLossLimitPct).toBe(0.02);
  });
});

describe("RiskPolicy.userSavedAt — S3 §8.3 (Q-02 / MT5-23)", () => {
  it("SqlJs: seed -> undefined (chan live); save co timestamp -> doc lai; save khong mang timestamp -> GIU gia tri cu", async () => {
    const { db } = await openMemoryBacked();
    const log = new SqlJsExecutionLog(db);
    expect(log.getRiskPolicy("LIVE").userSavedAt).toBeUndefined();
    log.saveRiskPolicy({ ...DEFAULT_RISK_POLICY_LIVE, userSavedAt: 1_700_000_000_000 });
    expect(log.getRiskPolicy("LIVE").userSavedAt).toBe(1_700_000_000_000);
    // Luu lai khong mang userSavedAt (duong seed/pending): KHONG xoa timestamp cu.
    log.saveRiskPolicy({ ...DEFAULT_RISK_POLICY_LIVE, riskPct: 0.02 });
    expect(log.getRiskPolicy("LIVE").userSavedAt).toBe(1_700_000_000_000);
    expect(log.getRiskPolicy("LIVE").riskPct).toBe(0.02);
    // Luu timestamp moi -> ghi de.
    log.saveRiskPolicy({ ...DEFAULT_RISK_POLICY_LIVE, userSavedAt: 1_700_000_000_001 });
    expect(log.getRiskPolicy("LIVE").userSavedAt).toBe(1_700_000_000_001);
  });

  it("Memory: giu userSavedAt cu khi save khong mang gia tri moi", () => {
    const log = new MemoryExecutionLog();
    expect(log.getRiskPolicy("PAPER").userSavedAt).toBeUndefined();
    log.saveRiskPolicy({ ...DEFAULT_RISK_POLICY_PAPER, userSavedAt: 5_000 });
    log.saveRiskPolicy({ ...DEFAULT_RISK_POLICY_PAPER, riskPct: 0.02 });
    expect(log.getRiskPolicy("PAPER").userSavedAt).toBe(5_000);
  });

  it("migration: DB cu (khong co cot user_saved_at) duoc them cot khi mo, du lieu cu nguyen ven, userSavedAt undefined", async () => {
    const { db } = await openMemoryBacked();
    db.exec(`CREATE TABLE risk_policies (
      mode TEXT PRIMARY KEY,
      risk_pct REAL NOT NULL,
      daily_loss_limit_pct REAL NOT NULL,
      max_open_positions INTEGER NOT NULL,
      max_pending_intents INTEGER NOT NULL DEFAULT 1,
      max_lot REAL,
      news_pause_min INTEGER NOT NULL DEFAULT 15,
      allowed_symbols TEXT NOT NULL DEFAULT '["XAUUSD","XAGUSD","BTCUSDT","ETHUSDT"]',
      pending_json TEXT,
      max_total_open_risk_pct REAL,
      max_drawdown_pct REAL,
      updated_at INTEGER NOT NULL
    );`);
    db.run(
      `INSERT INTO risk_policies
       (mode, risk_pct, daily_loss_limit_pct, max_open_positions,
        max_pending_intents, max_lot, news_pause_min, allowed_symbols, updated_at)
       VALUES ('LIVE', 0.01, 0.02, 3, 1, NULL, 15, '["XAUUSD"]', 1000)`,
    );
    const log = new SqlJsExecutionLog(db);
    const policy = log.getRiskPolicy("LIVE");
    expect(policy.riskPct).toBe(0.01);
    expect(policy.userSavedAt).toBeUndefined();
    const cols = db.all("PRAGMA table_info(risk_policies)");
    expect(cols.some((c) => c["name"] === "user_saved_at")).toBe(true);
  });
});

describe("SqlJsExecutionLog — risk events", () => {
  it("log/list moi nhat truoc, gioi han limit", async () => {
    const { db } = await openMemoryBacked();
    const log = new SqlJsExecutionLog(db);
    log.logRiskEvent("KILL_SWITCH_ON", '{"by":"admin"}', "admin", 1000);
    log.logRiskEvent("RISK_REJECT", '{"code":"DAILY_LOSS_LIMIT"}', "risk-gate", 2000);
    const listed = log.listRiskEvents();
    expect(listed.map((e) => e.kind)).toEqual(["RISK_REJECT", "KILL_SWITCH_ON"]);
    expect(listed[0]).toMatchObject({ ts: 2000, actor: "risk-gate" });
    expect(log.listRiskEvents(1)).toHaveLength(1);
  });
});

describe("SqlKillSwitchStore — kill switch ben qua restart", () => {
  it("chua tung luu -> load() null (KillSwitch.isOn coi null la TAT); save/load giu trang thai; mo lai DB van nho BAT", async () => {
    const { db, reopen } = await openMemoryBacked();
    const store = new SqlKillSwitchStore(db);
    expect(store.load()).toBeNull();
    store.save({ enabled: true, enabledAtMs: 3000, enabledBy: "admin", reason: "Dung khan" });
    expect(store.load()).toEqual({
      enabled: true,
      enabledAtMs: 3000,
      enabledBy: "admin",
      reason: "Dung khan",
    });

    const db2 = await reopen();
    expect(new SqlKillSwitchStore(db2).load()).toEqual({
      enabled: true,
      enabledAtMs: 3000,
      enabledBy: "admin",
      reason: "Dung khan",
    });
    // Tat -> luu lai trang thai tat (khong phai xoa dong)
    new SqlKillSwitchStore(db2).save({
      enabled: false,
      enabledAtMs: null,
      enabledBy: "admin",
      reason: null,
    });
    expect(new SqlKillSwitchStore(db2).load()?.enabled).toBe(false);
  });
});

describe("MemoryExecutionLog — cung semantics nhu SqlJs", () => {
  it("seed policy, CRUD intents/positions/journal/events giong ban SQL", () => {
    const log: ExecutionStore = new MemoryExecutionLog();
    expect(log.getRiskPolicy("PAPER")).toEqual(DEFAULT_RISK_POLICY_PAPER);
    log.saveIntent(intent());
    log.saveIntent(intent({ id: "gp-2-1", state: "FILLED" }));
    expect(log.listIntents({ state: "FILLED" }).map((i) => i.id)).toEqual(["gp-2-1"]);
    expect(log.getIntent("gp-khong-co")).toBeNull();

    const ev = log.logOrderEvent({
      intentId: "gp-1-1",
      fromState: null,
      toState: "DRAFT",
      ts: 1000,
      reason: null,
      actor: "user",
    });
    expect(ev.id).toMatch(/^ev-/);
    expect(log.listOrderEvents("gp-1-1")).toHaveLength(1);

    log.savePosition(position());
    expect(log.listOpenPositions(true)).toHaveLength(1);
    log.saveJournalTrade(journalTrade());
    expect(log.listJournalTrades({ isPaper: true })).toHaveLength(1);

    log.logRiskEvent("POLICY_CHANGE", "{}", "admin", 1000);
    expect(log.listRiskEvents()).toHaveLength(1);
    log.saveRiskPolicy({ ...DEFAULT_RISK_POLICY_LIVE, maxOpenPositions: 5 });
    expect(log.getRiskPolicy("LIVE").maxOpenPositions).toBe(5);
    // Ban SQL van giu mac dinh — 2 store doc lap
    expect(DEFAULT_RISK_POLICY_LIVE.maxOpenPositions).toBe(3);
  });

  it("pendingIncrease sao chep sau (sua ban doc khong anh huong ban luu, MT5-19)", () => {
    const log = new MemoryExecutionLog();
    log.saveRiskPolicy({
      ...DEFAULT_RISK_POLICY_PAPER,
      pendingIncrease: { effectiveDay: "2026-12-01", dailyLossLimitPct: 0.05 },
    });
    const read = log.getRiskPolicy("PAPER");
    expect(read.pendingIncrease).toEqual({ effectiveDay: "2026-12-01", dailyLossLimitPct: 0.05 });
    if (read.pendingIncrease !== null && read.pendingIncrease !== undefined) {
      read.pendingIncrease.dailyLossLimitPct = 0.09;
    }
    expect(log.getRiskPolicy("PAPER").pendingIncrease?.dailyLossLimitPct).toBe(0.05);
  });
});

describe("SqlJsExecutionLog — V11-5 §8.2/§8.3 (decisionId/costs/followedPlan)", () => {
  it("journal round-trip: du 3 truong moi (decisionId/costs/followedPlan=true)", async () => {
    const { db } = await openMemoryBacked();
    const log = new SqlJsExecutionLog(db);
    log.saveJournalTrade(
      journalTrade({
        decisionId: "dec-XAUUSD-1000-BUY",
        costs: { spread: 0, slippage: 2, fee: 5 },
        followedPlan: true,
        fees: 7,
      }),
    );
    const read = log.listJournalTrades();
    expect(read).toHaveLength(1);
    expect(read[0]?.decisionId).toBe("dec-XAUUSD-1000-BUY");
    expect(read[0]?.costs).toEqual({ spread: 0, slippage: 2, fee: 5 });
    expect(read[0]?.followedPlan).toBe(true);
    expect(read[0]?.fees).toBe(7);
  });

  it("journal round-trip: followedPlan=false (0) + lenh cu (khong co 3 truong) -> null", async () => {
    const { db } = await openMemoryBacked();
    const log = new SqlJsExecutionLog(db);
    log.saveJournalTrade(journalTrade({ id: "jt-false", followedPlan: false }));
    log.saveJournalTrade(journalTrade({ id: "jt-old" }));
    const byId = new Map(log.listJournalTrades().map((t) => [t.id, t]));
    expect(byId.get("jt-false")?.followedPlan).toBe(false);
    expect(byId.get("jt-false")?.decisionId).toBeNull();
    expect(byId.get("jt-false")?.costs).toBeNull();
    expect(byId.get("jt-old")?.followedPlan).toBeNull();
    expect(byId.get("jt-old")?.decisionId).toBeNull();
    expect(byId.get("jt-old")?.costs).toBeNull();
  });

  it("intent round-trip: decisionId duoc luu + doc lai", async () => {
    const { db } = await openMemoryBacked();
    const log = new SqlJsExecutionLog(db);
    log.saveIntent(intent({ decisionId: "dec-XAUUSD-1000-BUY" }));
    expect(log.getIntent("gp-1-1")?.decisionId).toBe("dec-XAUUSD-1000-BUY");
    log.saveIntent(intent({ id: "gp-1-2", decisionId: null }));
    expect(log.getIntent("gp-1-2")?.decisionId).toBeNull();
  });

  it("migration: DB cu (khong co 3 cot journal + decision_id intent) duoc them cot khi mo, du lieu cu nguyen ven", async () => {
    const { db } = await openMemoryBacked();
    // Tao 2 bang theo schema CU (truoc V11-5 PR3) + 1 dong cu moi bang.
    db.exec(`CREATE TABLE execution_intents (
      id TEXT PRIMARY KEY,
      rule_id TEXT NOT NULL,
      alert_event_id TEXT,
      symbol TEXT NOT NULL,
      side TEXT NOT NULL,
      mode TEXT NOT NULL,
      state TEXT NOT NULL,
      entry_price REAL,
      stop_loss REAL,
      take_profit REAL,
      lot REAL,
      risk_amount REAL,
      risk_pct REAL,
      retcode INTEGER,
      broker_ticket TEXT,
      fill_price REAL,
      reject_code TEXT,
      reject_reason TEXT,
      is_paper INTEGER NOT NULL,
      is_admin_test INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );`);
    db.exec(`CREATE TABLE journal_trades (
      id TEXT PRIMARY KEY,
      client_order_id TEXT,
      ticket TEXT,
      symbol TEXT NOT NULL,
      side TEXT NOT NULL,
      entry_ts INTEGER NOT NULL,
      exit_ts INTEGER,
      entry_price REAL NOT NULL,
      exit_price REAL,
      volume REAL NOT NULL,
      pnl REAL,
      pnl_r REAL,
      fees REAL DEFAULT 0,
      sl REAL,
      tp REAL,
      is_paper INTEGER NOT NULL DEFAULT 1,
      is_admin_test INTEGER NOT NULL DEFAULT 0,
      is_external INTEGER NOT NULL DEFAULT 0,
      rule_id TEXT,
      note TEXT,
      created_at INTEGER NOT NULL
    );`);
    db.run(
      `INSERT INTO execution_intents
       (id, rule_id, alert_event_id, symbol, side, mode, state, entry_price,
        stop_loss, take_profit, lot, risk_amount, risk_pct, retcode,
        broker_ticket, fill_price, reject_code, reject_reason,
        is_paper, is_admin_test, created_at, updated_at)
       VALUES ('gp-old', 'r1', 'ev-1', 'XAUUSD', 'BUY', 'PAPER', 'CLOSED', 3650,
        3645, 3660, 0.2, 100, 0.01, 10009, 'paper-t1', 3650, NULL, NULL,
        1, 0, 1000, 5000)`,
    );
    db.run(
      `INSERT INTO journal_trades
       (id, client_order_id, ticket, symbol, side, entry_ts, exit_ts,
        entry_price, exit_price, volume, pnl, pnl_r, fees, sl, tp,
        is_paper, is_admin_test, is_external, rule_id, note, created_at)
       VALUES ('jt-old', 'gp-old', 'paper-t1', 'XAUUSD', 'BUY', 2000, 5000,
        3650, 3652, 0.2, 40, 0.4, 0, 3645, 3660,
        1, 0, 0, 'r1', NULL, 5000)`,
    );
    // Mo log: ensureExecutionSchema phai tu them 4 cot (khong xoa bang).
    const log = new SqlJsExecutionLog(db);
    // Du lieu cu nguyen ven; truong moi doc ra null.
    const oldIntent = log.getIntent("gp-old");
    expect(oldIntent?.symbol).toBe("XAUUSD");
    expect(oldIntent?.decisionId).toBeNull();
    const oldTrade = log.listJournalTrades()[0];
    expect(oldTrade?.pnl).toBe(40);
    expect(oldTrade?.decisionId).toBeNull();
    expect(oldTrade?.costs).toBeNull();
    expect(oldTrade?.followedPlan).toBeNull();
    // Luu dong moi co du truong moi -> doc lai dung.
    log.saveJournalTrade(
      journalTrade({
        id: "jt-new",
        decisionId: "dec-XAUUSD-2000-SELL",
        costs: { spread: 1, slippage: 2, fee: 5 },
        followedPlan: true,
      }),
    );
    const readNew = log.listJournalTrades().find((t) => t.id === "jt-new");
    expect(readNew?.decisionId).toBe("dec-XAUUSD-2000-SELL");
    expect(readNew?.costs).toEqual({ spread: 1, slippage: 2, fee: 5 });
    expect(readNew?.followedPlan).toBe(true);
    // Mo lai lan nua (idempotent): ALTER khong chay 2 lan, du lieu con nguyen.
    const log2 = new SqlJsExecutionLog(db);
    expect(log2.listJournalTrades()).toHaveLength(2);
  });
});
