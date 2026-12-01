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
});
