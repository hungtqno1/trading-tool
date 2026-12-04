import { describe, expect, it } from "vitest";
import { createSqlJsDb, loadSqlJs } from "./sqlite-db.js";
import { SqlJsCandleStore } from "./sqlite-candle-store.js";
import {
  InMemoryDecisionEventsStore,
  type DecisionEventRecord,
  type TradePlanRecord,
} from "./decision-events-store.js";
import { InMemoryRiskAccountStore } from "./risk-account-store.js";
import { migrateToLatest, migrateToVersion, getSchemaVersion } from "./sqlite-migrations.js";

const sqlJsPromise = loadSqlJs();

async function openStore(): Promise<SqlJsCandleStore> {
  const sqlJs = await sqlJsPromise;
  const db = createSqlJsDb(sqlJs);
  return new SqlJsCandleStore(db);
}

const EVENT: DecisionEventRecord = {
  id: "XAUUSD|M15|1700000000000|CLOSE",
  symbol: "XAUUSD",
  timeframe: "M15",
  ts: 1_700_000_000_000,
  decision: "BUY",
  buyScore: 81.2,
  sellScore: 60,
  regime: "UPTREND",
  reasons: ["CLOSE"],
  strategyVersion: "v1.2.0",
  dataSnapshotId: null,
};

const PLAN: TradePlanRecord = {
  id: "plan-dec-1",
  decisionId: "dec-1",
  side: "BUY",
  entry: 3650,
  sl: 3635,
  tp1: 3670,
  tp2: 3690,
  rr: 1.29,
  riskAmount: 50,
  size: 0.03,
  sizeMissingReason: null,
  invalidation: 3640,
  expiryTs: 1_700_000_900_000,
  assumptions: {
    spreadUsd: 30,
    slippageUsd: 0,
    feeUsd: 0,
    method: "zone",
    spreadNote: null,
  },
  strategyVersion: "v1.2.0",
};

describe("InMemoryDecisionEventsStore", () => {
  it("save/list/get round-trip; save trung id ghi de", () => {
    const store = new InMemoryDecisionEventsStore();
    store.saveDecisionEvent(EVENT);
    store.saveDecisionEvent({
      ...EVENT,
      id: "XAUUSD|M15|1700000900000|PRE",
      ts: 1_700_000_900_000,
      reasons: ["PRE"],
    });
    expect(store.listDecisionEvents("XAUUSD", 0, 2_000_000_000_000)).toHaveLength(2);
    expect(store.listDecisionEvents("BTCUSDT", 0, 2_000_000_000_000)).toHaveLength(0);
    store.saveDecisionEvent({ ...EVENT, buyScore: 82 });
    expect(store.listDecisionEvents("XAUUSD", 0, 2_000_000_000_000)[0]?.buyScore).toBe(82);
    store.saveTradePlan(PLAN);
    expect(store.getTradePlan("plan-dec-1")).toEqual(PLAN);
    expect(store.listTradePlansByDecision("dec-1")).toHaveLength(1);
    expect(store.getTradePlan("khong-co")).toBeNull();
  });

  it("InMemoryRiskAccountStore: save/get/list/log", () => {
    const store = new InMemoryRiskAccountStore();
    expect(store.getRiskAccount("paper")).toBeNull();
    store.saveRiskAccount({
      source: "paper",
      capitalUsd: 10_000,
      peakEquityUsd: 10_000,
      updatedAt: 1000,
    });
    expect(store.getRiskAccount("paper")?.capitalUsd).toBe(10_000);
    store.logRiskConfig({
      id: "log-1",
      ts: 2000,
      kind: "source-change",
      oldValue: "paper",
      newValue: "manual",
      note: "người dùng đổi nguồn",
    });
    expect(store.listRiskConfigLog()).toHaveLength(1);
  });
});

describe("SqlJsCandleStore — decision events + trade plans (V11-4b §4/§5, SQLite that)", () => {
  it("save/list decision events round-trip (reasons JSON, snapshot null)", async () => {
    const store = await openStore();
    expect(store.listDecisionEvents("XAUUSD", 0, 2_000_000_000_000)).toHaveLength(0);
    store.saveDecisionEvent(EVENT);
    store.saveDecisionEvent({
      ...EVENT,
      id: "XAUUSD|M15|1700000900000|PRE",
      ts: 1_700_000_900_000,
      decision: "BUY",
      reasons: ["PRE"],
      dataSnapshotId: "snap-1",
    });
    const rows = store.listDecisionEvents("XAUUSD", 0, 2_000_000_000_000);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual(EVENT);
    expect(rows[1]?.reasons).toEqual(["PRE"]);
    expect(rows[1]?.dataSnapshotId).toBe("snap-1");
  });

  it("save/get trade plan round-trip (entry_json dong goi side/invalidation/version)", async () => {
    const store = await openStore();
    store.saveTradePlan(PLAN);
    expect(store.getTradePlan("plan-dec-1")).toEqual(PLAN);
    expect(store.listTradePlansByDecision("dec-1")).toHaveLength(1);
    expect(store.getTradePlan("khong-co")).toBeNull();
  });

  it("sizeMissingReason suy ra khi doc: SPEC_MISSING (size + riskAmount null) / SIZE_REJECTED (chi size null)", async () => {
    const store = await openStore();
    store.saveTradePlan({
      ...PLAN,
      id: "plan-spec-missing",
      size: null,
      riskAmount: null,
      sizeMissingReason: "SPEC_MISSING",
    });
    store.saveTradePlan({
      ...PLAN,
      id: "plan-rejected",
      size: null,
      riskAmount: 50,
      sizeMissingReason: "SIZE_REJECTED",
    });
    expect(store.getTradePlan("plan-spec-missing")?.sizeMissingReason).toBe("SPEC_MISSING");
    expect(store.getTradePlan("plan-rejected")?.sizeMissingReason).toBe("SIZE_REJECTED");
  });

  it("entry_json dang cu (so tho) -> bo qua, khong doan side", async () => {
    const sqlJs = await sqlJsPromise;
    const db = createSqlJsDb(sqlJs);
    const raw = new SqlJsCandleStore(db);
    // Ghi truc tiep 1 dong cu (entry_json = so tho) roi doc qua store.
    db.exec(`CREATE TABLE IF NOT EXISTS trade_plans (
      id TEXT PRIMARY KEY, decision_id TEXT NOT NULL, entry_json TEXT NOT NULL,
      sl REAL, tp1 REAL, tp2 REAL, rr REAL, risk_amount REAL, size REAL,
      expiry INTEGER, assumptions_json TEXT
    );`);
    db.run(
      `INSERT INTO trade_plans (id, decision_id, entry_json, sl, tp1, tp2, rr, risk_amount, size, expiry, assumptions_json)
       VALUES ('plan-old', 'dec-old', '3650', 3635, 3670, 3690, 1.29, 50, 0.03, 1700000900000, '{}')`,
    );
    expect(raw.getTradePlan("plan-old")).toBeNull();
    expect(raw.listTradePlansByDecision("dec-old")).toHaveLength(0);
  });

  it("risk accounts + config log round-trip (SQLite that)", async () => {
    const store = await openStore();
    expect(store.getRiskAccount("paper")).toBeNull();
    store.saveRiskAccount({
      source: "paper",
      capitalUsd: 10_000,
      peakEquityUsd: 10_500,
      updatedAt: 1000,
    });
    store.saveRiskAccount({
      source: "manual",
      capitalUsd: 5_000,
      peakEquityUsd: 5_000,
      updatedAt: 1000,
    });
    expect(store.getRiskAccount("paper")).toEqual({
      source: "paper",
      capitalUsd: 10_000,
      peakEquityUsd: 10_500,
      updatedAt: 1000,
    });
    expect(store.listRiskAccounts().map((a) => a.source)).toEqual(["manual", "paper"]);
    store.logRiskConfig({
      id: "log-1",
      ts: 2000,
      kind: "source-change",
      oldValue: "paper",
      newValue: "manual",
      note: "người dùng đổi nguồn",
    });
    const log = store.listRiskConfigLog();
    expect(log).toHaveLength(1);
    expect(log[0]?.kind).toBe("source-change");
    expect(log[0]?.newValue).toBe("manual");
  });

  it("DB o v4 migrate len v5: bang moi co, du lieu cu con nguyen", async () => {
    const sqlJs = await sqlJsPromise;
    const db = createSqlJsDb(sqlJs);
    migrateToVersion(db, 4);
    expect(getSchemaVersion(db)).toBe(4);
    const store = new SqlJsCandleStore(db);
    store.saveRiskAccount({
      source: "paper",
      capitalUsd: 10_000,
      peakEquityUsd: 10_000,
      updatedAt: 1000,
    });
    // migrateToLatest tu v4 len v5 chi them bang — khong xoa bang cu.
    const result = migrateToLatest(db);
    expect(result).toEqual({ fromVersion: 4, toVersion: 5, applied: ["v11-4b-risk-accounts"] });
    expect(store.getRiskAccount("paper")?.capitalUsd).toBe(10_000);
  });
});
