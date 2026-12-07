/**
 * ExecutionStore — GD8 S2 (R3 §5 schema SQLite, §2.5 quy tac ghi DB).
 *
 * Luu ben: execution_intents, positions, journal_trades, risk_policies,
 * kill_switch_state, risk_events + order_events.
 *
 * LECH SO VOI R3 (ghi ro de parent ghi ADR):
 * (a) R3 §5 khong dinh nghia bang orders rieng — "orders o SENDING" duoc
 *     hien thuc bang chinh dong execution_intents chuyen trang thai (kem
 *     order_events audit), khong tao them bang orders.
 * (b) R3 §5 khong dinh nghia bang order_events — da THEM (can cho quy
 *     tac "moi chuyen trang thai deu ghi log").
 * (c) mt5_accounts KHONG lam o GD8 (chua co MT5 — theo brief).
 * (d) execution_intents them cot is_paper + is_admin_test ngoai §5
 *     (brief yeu cau moi bang lenh co is_paper).
 * (e) broker_ticket luu TEXT (brief: ExecutionIntent.brokerTicket la
 *     string|null — ticket Paper dang `paper-<uuid>`), khong phai
 *     INTEGER nhu R3 §5 viet.
 * (f) risk_policies them cot max_pending_intents (ngoai §5) — RiskPolicy
 *     that co truong maxPendingIntents (co dinh 1 o lat cat 1), bang R3
 *     khong co cot nay nen phai them de round-trip dung.
 * (g) RiskPolicy that KHONG co updatedAt — cot updated_at cua bang duoc
 *     dong dau Date.now() khi ghi (chi la audit cua DB).
 * (h) KillSwitchState that: enabledAtMs (khong phai enabledAt),
 *     enabledBy: string (khong null); KillSwitchStore.load() tra
 *     KillSwitchState | null (null = chua tung luu).
 *
 * Moi ghi dung tham so `?` (khong noi chuoi SQL). KHONG sua bang cu
 * (candles_m1, alert_events).
 *
 * GHI CHU VE FLUSH: goldpulse.db debounce 5 s nhu GD6 — lenh o SENDING/
 * SENT phai duoc flush ngay (khong cho debounce) de mat dien khong mat
 * dau vet lenh da gui. Do la trach nhiem cua tang desktop (goi
 * storage.flush()), khong phai cua package nay.
 *
 * PHU THUOC @goldpulse/risk: RiskPolicy / KillSwitchStore /
 * KillSwitchState / cac DEFAULT_RISK_POLICY_* lay tu package risk that
 * (da kiem chung truc tiep — xem ghi chu o cuoi file). KHONG dinh nghia
 * lai o day.
 */

import type { SqlJsDb, SqlValue } from "@goldpulse/core";
import {
  DEFAULT_RISK_POLICY_LIVE,
  DEFAULT_RISK_POLICY_PAPER,
  type KillSwitchState,
  type KillSwitchStore,
  type PendingPolicyIncrease,
  type RiskPolicy,
} from "@goldpulse/risk";
import { randomUuid } from "./client-order-id.js";
import type {
  ExecutionIntent,
  ExecutionMode,
  IntentState,
  JournalTrade,
  OrderEvent,
  Position,
} from "./types.js";

/** 1 dong risk_events (audit) — tra ve tu listRiskEvents(). */
export interface RiskEventRow {
  id: string;
  ts: number;
  kind: string;
  detailJson: string;
  actor: string;
}

/** Noi luu ben cho execution: intents, positions, journal, policy, events. */
export interface ExecutionStore {
  ensureSchema(): void;
  saveIntent(intent: ExecutionIntent): void;
  getIntent(id: string): ExecutionIntent | null;
  listIntents(filter?: {
    mode?: ExecutionMode;
    state?: IntentState;
    symbol?: string;
  }): ExecutionIntent[];
  logOrderEvent(event: Omit<OrderEvent, "id">): OrderEvent;
  listOrderEvents(intentId: string): OrderEvent[];
  savePosition(pos: Position): void;
  getPosition(ticket: string): Position | null;
  listOpenPositions(isPaper: boolean): Position[];
  saveJournalTrade(trade: JournalTrade): void;
  listJournalTrades(filter?: { isPaper?: boolean; symbol?: string }): JournalTrade[];
  getRiskPolicy(mode: ExecutionMode): RiskPolicy;
  saveRiskPolicy(policy: RiskPolicy): void;
  logRiskEvent(kind: string, detailJson: string, actor: string, ts?: number): void;
  listRiskEvents(limit?: number): RiskEventRow[];
}

/** DDL cac bang execution (idempotent — goi moi lan mo DB). */
export const EXECUTION_SCHEMA = `
CREATE TABLE IF NOT EXISTS execution_intents (
  id TEXT PRIMARY KEY,
  rule_id TEXT NOT NULL,
  alert_event_id TEXT,
  decision_id TEXT,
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
);
CREATE INDEX IF NOT EXISTS idx_intents_state ON execution_intents(state);
CREATE INDEX IF NOT EXISTS idx_intents_symbol ON execution_intents(symbol);
CREATE TABLE IF NOT EXISTS positions (
  ticket TEXT PRIMARY KEY,
  client_order_id TEXT,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL,
  volume REAL NOT NULL,
  price_open REAL NOT NULL,
  price_current REAL,
  stop_loss REAL,
  take_profit REAL,
  profit REAL,
  magic INTEGER,
  is_paper INTEGER NOT NULL DEFAULT 1,
  is_external INTEGER NOT NULL DEFAULT 0,
  opened_at INTEGER NOT NULL,
  closed_at INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS journal_trades (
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
  decision_id TEXT,
  costs_json TEXT,
  followed_plan INTEGER,
  sl REAL,
  tp REAL,
  is_paper INTEGER NOT NULL DEFAULT 1,
  is_admin_test INTEGER NOT NULL DEFAULT 0,
  is_external INTEGER NOT NULL DEFAULT 0,
  rule_id TEXT,
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS risk_policies (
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
  user_saved_at INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS kill_switch_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0,
  enabled_at INTEGER,
  enabled_by TEXT,
  reason TEXT
);
CREATE TABLE IF NOT EXISTS risk_events (
  id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,
  kind TEXT NOT NULL,
  detail_json TEXT,
  actor TEXT
);
CREATE INDEX IF NOT EXISTS idx_risk_events_ts ON risk_events(ts);
CREATE TABLE IF NOT EXISTS order_events (
  id TEXT PRIMARY KEY,
  intent_id TEXT NOT NULL,
  from_state TEXT,
  to_state TEXT NOT NULL,
  ts INTEGER NOT NULL,
  reason TEXT,
  actor TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_events_intent ON order_events(intent_id);
`;

/** Tao schema execution neu chua co. */
export function ensureExecutionSchema(db: SqlJsDb): void {
  db.exec(EXECUTION_SCHEMA);
  // Migration nhe cho DB da co tu truoc GD8-S2-fix (MT5-19): them cot
  // pending_json neu chua co (CREATE TABLE IF NOT EXISTS khong them cot
  // cho bang da ton tai). ALTER TABLE ... ADD COLUMN an toan khi chay lai.
  const cols = db.all("PRAGMA table_info(risk_policies)");
  if (!cols.some((c) => c["name"] === "pending_json")) {
    db.exec("ALTER TABLE risk_policies ADD COLUMN pending_json TEXT");
  }
  // V11-4b §6.4 (D-2): 2 cot gioi han moi cua RiskPolicy (preset nguoi
  // moi). DB cu: cot NULL -> policyFromRow dien mac dinh 0,02 / 0,10.
  if (!cols.some((c) => c["name"] === "max_total_open_risk_pct")) {
    db.exec("ALTER TABLE risk_policies ADD COLUMN max_total_open_risk_pct REAL");
  }
  if (!cols.some((c) => c["name"] === "max_drawdown_pct")) {
    db.exec("ALTER TABLE risk_policies ADD COLUMN max_drawdown_pct REAL");
  }
  // S3 §8.3 (Q-02): cot user_saved_at — lan cuoi user Save policy o
  // Risk Settings. DB cu: cot NULL -> policyFromRow dien null (user cu
  // bi chan live cho toi khi Save 1 lan — fail-closed, da chap nhan).
  if (!cols.some((c) => c["name"] === "user_saved_at")) {
    db.exec("ALTER TABLE risk_policies ADD COLUMN user_saved_at INTEGER");
  }
  // V11-5 §8.2/§8.3: JournalTrade them decision_id / costs_json /
  // followed_plan; ExecutionIntent them decision_id. DB cu: 3 cot moi
  // NULL -> journalFromRow/intentFromRow dien null (lenh cu khong co
  // plan/chi phi — khong mat du lieu cu). Khong migration moi (mau GD8).
  const intentCols = db.all("PRAGMA table_info(execution_intents)");
  if (!intentCols.some((c) => c["name"] === "decision_id")) {
    db.exec("ALTER TABLE execution_intents ADD COLUMN decision_id TEXT");
  }
  const journalCols = db.all("PRAGMA table_info(journal_trades)");
  for (const [name, type] of [
    ["decision_id", "TEXT"],
    ["costs_json", "TEXT"],
    ["followed_plan", "INTEGER"],
  ] as const) {
    if (!journalCols.some((c) => c["name"] === name)) {
      db.exec(`ALTER TABLE journal_trades ADD COLUMN ${name} ${type}`);
    }
  }
}

/** Doc/ghi pendingIncrease (JSON) — du lieu hong thi bo qua (null), khong crash. */
function pendingFromJson(value: SqlValue | undefined): PendingPolicyIncrease | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null) return null;
    const p = parsed as Record<string, unknown>;
    if (typeof p["effectiveDay"] !== "string") return null;
    const out: PendingPolicyIncrease = { effectiveDay: p["effectiveDay"] };
    if (typeof p["dailyLossLimitPct"] === "number") out.dailyLossLimitPct = p["dailyLossLimitPct"];
    if (typeof p["maxOpenPositions"] === "number") out.maxOpenPositions = p["maxOpenPositions"];
    if (p["maxLot"] === null || typeof p["maxLot"] === "number") out.maxLot = p["maxLot"];
    return out;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Chuyen doi dong SQL <-> object                                      */
/* ------------------------------------------------------------------ */

function asNum(value: SqlValue | undefined, fallback: number): number {
  return typeof value === "number" ? value : fallback;
}

function asNumOrNull(value: SqlValue | undefined): number | null {
  return typeof value === "number" ? value : null;
}

function asStr(value: SqlValue | undefined, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function asStrOrNull(value: SqlValue | undefined): string | null {
  return typeof value === "string" ? value : null;
}

function asBool(value: SqlValue | undefined): boolean {
  return value === 1;
}

function parseAllowedSymbols(raw: SqlValue | undefined): string[] {
  if (typeof raw !== "string" || raw === "") return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === "string");
  } catch {
    return [];
  }
}

type SqlRow = Record<string, SqlValue>;

function intentFromRow(row: SqlRow): ExecutionIntent {
  return {
    id: asStr(row["id"], ""),
    ruleId: asStr(row["rule_id"], ""),
    alertEventId: asStrOrNull(row["alert_event_id"]),
    decisionId: asStrOrNull(row["decision_id"]),
    symbol: asStr(row["symbol"], ""),
    side: asStr(row["side"], "") === "SELL" ? "SELL" : "BUY",
    mode: asStr(row["mode"], "") === "LIVE" ? "LIVE" : "PAPER",
    state: asStr(row["state"], "DRAFT") as IntentState,
    entryPrice: asNum(row["entry_price"], 0),
    stopLoss: asNumOrNull(row["stop_loss"]),
    takeProfit: asNumOrNull(row["take_profit"]),
    lot: asNumOrNull(row["lot"]),
    riskAmount: asNumOrNull(row["risk_amount"]),
    riskPct: asNumOrNull(row["risk_pct"]),
    retcode: asNumOrNull(row["retcode"]),
    brokerTicket: asStrOrNull(row["broker_ticket"]),
    fillPrice: asNumOrNull(row["fill_price"]),
    rejectCode: asStrOrNull(row["reject_code"]),
    rejectReason: asStrOrNull(row["reject_reason"]),
    isPaper: asBool(row["is_paper"]),
    isAdminTest: asBool(row["is_admin_test"]),
    createdAt: asNum(row["created_at"], 0),
    updatedAt: asNum(row["updated_at"], 0),
  };
}

function positionFromRow(row: SqlRow): Position {
  return {
    ticket: asStr(row["ticket"], ""),
    clientOrderId: asStr(row["client_order_id"], ""),
    symbol: asStr(row["symbol"], ""),
    side: asStr(row["side"], "") === "SELL" ? "SELL" : "BUY",
    volume: asNum(row["volume"], 0),
    priceOpen: asNum(row["price_open"], 0),
    priceCurrent: asNumOrNull(row["price_current"]),
    stopLoss: asNumOrNull(row["stop_loss"]),
    takeProfit: asNumOrNull(row["take_profit"]),
    profit: asNum(row["profit"], 0),
    magic: asNum(row["magic"], 0),
    isPaper: asBool(row["is_paper"]),
    isExternal: asBool(row["is_external"]),
    openedAt: asNum(row["opened_at"], 0),
    closedAt: asNumOrNull(row["closed_at"]),
    updatedAt: asNum(row["updated_at"], 0),
  };
}

/** Doc/ghi costs (JSON) — du lieu hong thi bo qua (null), khong crash. */
function costsFromJson(
  value: SqlValue | undefined,
): { spread: number; slippage: number; fee: number } | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null) return null;
    const p = parsed as Record<string, unknown>;
    if (
      typeof p["spread"] !== "number" ||
      typeof p["slippage"] !== "number" ||
      typeof p["fee"] !== "number"
    ) {
      return null;
    }
    return { spread: p["spread"], slippage: p["slippage"], fee: p["fee"] };
  } catch {
    return null;
  }
}

function costsToJson(
  costs: { spread: number; slippage: number; fee: number } | null | undefined,
): string | null {
  if (costs === null || costs === undefined) return null;
  return JSON.stringify({ spread: costs.spread, slippage: costs.slippage, fee: costs.fee });
}

/** followed_plan: 1 -> true, 0 -> false, NULL/khac -> null (khong co plan). */
function followedPlanFromValue(value: SqlValue | undefined): boolean | null {
  if (value === 1) return true;
  if (value === 0) return false;
  return null;
}

function journalFromRow(row: SqlRow): JournalTrade {
  return {
    id: asStr(row["id"], ""),
    clientOrderId: asStrOrNull(row["client_order_id"]),
    ticket: asStrOrNull(row["ticket"]),
    symbol: asStr(row["symbol"], ""),
    side: asStr(row["side"], "") === "SELL" ? "SELL" : "BUY",
    entryTs: asNum(row["entry_ts"], 0),
    exitTs: asNumOrNull(row["exit_ts"]),
    entryPrice: asNum(row["entry_price"], 0),
    exitPrice: asNumOrNull(row["exit_price"]),
    volume: asNum(row["volume"], 0),
    pnl: asNumOrNull(row["pnl"]),
    pnlR: asNumOrNull(row["pnl_r"]),
    fees: asNum(row["fees"], 0),
    decisionId: asStrOrNull(row["decision_id"]),
    costs: costsFromJson(row["costs_json"]),
    followedPlan: followedPlanFromValue(row["followed_plan"]),
    sl: asNumOrNull(row["sl"]),
    tp: asNumOrNull(row["tp"]),
    isPaper: asBool(row["is_paper"]),
    isAdminTest: asBool(row["is_admin_test"]),
    isExternal: asBool(row["is_external"]),
    ruleId: asStrOrNull(row["rule_id"]),
    note: asStrOrNull(row["note"]),
    createdAt: asNum(row["created_at"], 0),
  };
}

/**
 * RiskPolicy (goi @goldpulse/risk that) <-> dong risk_policies. Anh xa:
 * risk_pct <- riskPct, daily_loss_limit_pct <- dailyLossLimitPct,
 * max_open_positions <- maxOpenPositions, max_pending_intents <-
 * maxPendingIntents (cot THEM ngoai R3 §5 — RiskPolicy that co truong
 * nay, bang R3 khong co), max_lot <- maxLot, news_pause_min <-
 * newsPauseMin, allowed_symbols <- allowedSymbols (JSON).
 * V11-4b §6.4: max_total_open_risk_pct <- maxTotalOpenRiskPct,
 * max_drawdown_pct <- maxDrawdownPct (NULL o DB cu -> mac dinh 0,02/0,10).
 * RiskPolicy that KHONG co updatedAt — cot updated_at duoc dong dau Date.now() khi ghi.
 */
function policyFromRow(row: SqlRow): RiskPolicy {
  return {
    mode: asStr(row["mode"], "") === "LIVE" ? "LIVE" : "PAPER",
    riskPct: asNum(row["risk_pct"], 0),
    dailyLossLimitPct: asNum(row["daily_loss_limit_pct"], 0),
    maxOpenPositions: asNum(row["max_open_positions"], 0),
    maxPendingIntents: asNum(row["max_pending_intents"], 1),
    maxLot: asNumOrNull(row["max_lot"]),
    newsPauseMin: asNum(row["news_pause_min"], 0),
    allowedSymbols: parseAllowedSymbols(row["allowed_symbols"]),
    pendingIncrease: pendingFromJson(row["pending_json"]),
    maxTotalOpenRiskPct: asNum(row["max_total_open_risk_pct"], 0.02),
    maxDrawdownPct: asNum(row["max_drawdown_pct"], 0.1),
    // S3 §8.3: NULL o DB (seed/user cu) -> undefined de object doc ra
    // bang DEFAULT (test seed dung toEqual); != null van chan live.
    userSavedAt: asNumOrNull(row["user_saved_at"]) ?? undefined,
  };
}

function policyToParams(policy: RiskPolicy, userSavedAt: number | null): SqlValue[] {
  return [
    policy.mode,
    policy.riskPct,
    policy.dailyLossLimitPct,
    policy.maxOpenPositions,
    policy.maxPendingIntents,
    policy.maxLot,
    policy.newsPauseMin,
    JSON.stringify(policy.allowedSymbols),
    policy.pendingIncrease === undefined || policy.pendingIncrease === null
      ? null
      : JSON.stringify(policy.pendingIncrease),
    policy.maxTotalOpenRiskPct ?? 0.02,
    policy.maxDrawdownPct ?? 0.1,
    userSavedAt,
    Date.now(),
  ];
}

/* ------------------------------------------------------------------ */
/* SqlJsExecutionLog                                                   */
/* ------------------------------------------------------------------ */

/**
 * ExecutionStore ben SQLite (sql.js). Constructor tao schema + seed 2
 * RiskPolicy mac dinh (Paper/Live) neu bang risk_policies dang rong.
 */
export class SqlJsExecutionLog implements ExecutionStore {
  constructor(private readonly db: SqlJsDb) {
    this.ensureSchema();
    this.seedPoliciesIfEmpty();
  }

  ensureSchema(): void {
    ensureExecutionSchema(this.db);
  }

  private seedPoliciesIfEmpty(): void {
    const count = this.db.scalar("SELECT COUNT(*) FROM risk_policies");
    if (typeof count === "number" && count > 0) return;
    this.saveRiskPolicy({ ...DEFAULT_RISK_POLICY_PAPER });
    this.saveRiskPolicy({ ...DEFAULT_RISK_POLICY_LIVE });
  }

  saveIntent(intent: ExecutionIntent): void {
    this.db.run(
      `INSERT OR REPLACE INTO execution_intents
       (id, rule_id, alert_event_id, decision_id, symbol, side, mode, state, entry_price,
        stop_loss, take_profit, lot, risk_amount, risk_pct, retcode,
        broker_ticket, fill_price, reject_code, reject_reason,
        is_paper, is_admin_test, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        intent.id,
        intent.ruleId,
        intent.alertEventId,
        intent.decisionId ?? null,
        intent.symbol,
        intent.side,
        intent.mode,
        intent.state,
        intent.entryPrice,
        intent.stopLoss,
        intent.takeProfit,
        intent.lot,
        intent.riskAmount,
        intent.riskPct,
        intent.retcode,
        intent.brokerTicket,
        intent.fillPrice,
        intent.rejectCode,
        intent.rejectReason,
        intent.isPaper ? 1 : 0,
        intent.isAdminTest ? 1 : 0,
        intent.createdAt,
        intent.updatedAt,
      ],
    );
  }

  getIntent(id: string): ExecutionIntent | null {
    const row = this.db.get("SELECT * FROM execution_intents WHERE id = ?", [id]);
    return row === null ? null : intentFromRow(row);
  }

  listIntents(
    filter: { mode?: ExecutionMode; state?: IntentState; symbol?: string } = {},
  ): ExecutionIntent[] {
    const where: string[] = [];
    const params: SqlValue[] = [];
    if (filter.mode !== undefined) {
      where.push("mode = ?");
      params.push(filter.mode);
    }
    if (filter.state !== undefined) {
      where.push("state = ?");
      params.push(filter.state);
    }
    if (filter.symbol !== undefined) {
      where.push("symbol = ?");
      params.push(filter.symbol);
    }
    const sql =
      "SELECT * FROM execution_intents" +
      (where.length > 0 ? ` WHERE ${where.join(" AND ")}` : "") +
      " ORDER BY created_at ASC, id ASC";
    return this.db.all(sql, params).map(intentFromRow);
  }

  logOrderEvent(event: Omit<OrderEvent, "id">): OrderEvent {
    const saved: OrderEvent = { ...event, id: `ev-${randomUuid()}` };
    this.db.run(
      `INSERT INTO order_events
       (id, intent_id, from_state, to_state, ts, reason, actor)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        saved.id,
        saved.intentId,
        saved.fromState,
        saved.toState,
        saved.ts,
        saved.reason,
        saved.actor,
      ],
    );
    return saved;
  }

  listOrderEvents(intentId: string): OrderEvent[] {
    return this.db
      .all(
        `SELECT id, intent_id, from_state, to_state, ts, reason, actor
         FROM order_events WHERE intent_id = ? ORDER BY ts ASC, rowid ASC`,
        [intentId],
      )
      .map((row) => ({
        id: asStr(row["id"], ""),
        intentId: asStr(row["intent_id"], ""),
        fromState: asStrOrNull(row["from_state"]) as IntentState | null,
        toState: asStr(row["to_state"], "DRAFT") as IntentState,
        ts: asNum(row["ts"], 0),
        reason: asStrOrNull(row["reason"]),
        actor: asStr(row["actor"], ""),
      }));
  }

  savePosition(pos: Position): void {
    this.db.run(
      `INSERT OR REPLACE INTO positions
       (ticket, client_order_id, symbol, side, volume, price_open,
        price_current, stop_loss, take_profit, profit, magic,
        is_paper, is_external, opened_at, closed_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        pos.ticket,
        pos.clientOrderId,
        pos.symbol,
        pos.side,
        pos.volume,
        pos.priceOpen,
        pos.priceCurrent,
        pos.stopLoss,
        pos.takeProfit,
        pos.profit,
        pos.magic,
        pos.isPaper ? 1 : 0,
        pos.isExternal ? 1 : 0,
        pos.openedAt,
        pos.closedAt,
        pos.updatedAt,
      ],
    );
  }

  getPosition(ticket: string): Position | null {
    const row = this.db.get("SELECT * FROM positions WHERE ticket = ?", [ticket]);
    return row === null ? null : positionFromRow(row);
  }

  listOpenPositions(isPaper: boolean): Position[] {
    return this.db
      .all(
        `SELECT * FROM positions WHERE closed_at IS NULL AND is_paper = ?
         ORDER BY opened_at ASC, ticket ASC`,
        [isPaper ? 1 : 0],
      )
      .map(positionFromRow);
  }

  saveJournalTrade(trade: JournalTrade): void {
    this.db.run(
      `INSERT OR REPLACE INTO journal_trades
       (id, client_order_id, ticket, symbol, side, entry_ts, exit_ts,
        entry_price, exit_price, volume, pnl, pnl_r, fees, decision_id,
        costs_json, followed_plan, sl, tp,
        is_paper, is_admin_test, is_external, rule_id, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        trade.id,
        trade.clientOrderId,
        trade.ticket,
        trade.symbol,
        trade.side,
        trade.entryTs,
        trade.exitTs,
        trade.entryPrice,
        trade.exitPrice,
        trade.volume,
        trade.pnl,
        trade.pnlR,
        trade.fees,
        trade.decisionId ?? null,
        costsToJson(trade.costs),
        trade.followedPlan === null || trade.followedPlan === undefined
          ? null
          : trade.followedPlan
            ? 1
            : 0,
        trade.sl,
        trade.tp,
        trade.isPaper ? 1 : 0,
        trade.isAdminTest ? 1 : 0,
        trade.isExternal ? 1 : 0,
        trade.ruleId,
        trade.note,
        trade.createdAt,
      ],
    );
  }

  listJournalTrades(filter: { isPaper?: boolean; symbol?: string } = {}): JournalTrade[] {
    const where: string[] = [];
    const params: SqlValue[] = [];
    if (filter.isPaper !== undefined) {
      where.push("is_paper = ?");
      params.push(filter.isPaper ? 1 : 0);
    }
    if (filter.symbol !== undefined) {
      where.push("symbol = ?");
      params.push(filter.symbol);
    }
    const sql =
      "SELECT * FROM journal_trades" +
      (where.length > 0 ? ` WHERE ${where.join(" AND ")}` : "") +
      " ORDER BY entry_ts ASC, created_at ASC, id ASC";
    return this.db.all(sql, params).map(journalFromRow);
  }

  getRiskPolicy(mode: ExecutionMode): RiskPolicy {
    const row = this.db.get("SELECT * FROM risk_policies WHERE mode = ?", [mode]);
    if (row === null) {
      throw new Error(`Không tìm thấy RiskPolicy cho mode ${mode}`);
    }
    return policyFromRow(row);
  }

  saveRiskPolicy(policy: RiskPolicy): void {
    // S3 §8.3 (Q-02): INSERT OR REPLACE ghi de toan bo row — giu
    // user_saved_at cu khi policy truyen vao khong mang gia tri moi
    // (seed/pending truyen undefined -> giu; chi savePolicy() cua
    // service truyen timestamp moi).
    const current = this.db.get("SELECT user_saved_at FROM risk_policies WHERE mode = ?", [
      policy.mode,
    ]);
    const userSavedAt = policy.userSavedAt ?? asNumOrNull(current?.["user_saved_at"]) ?? null;
    this.db.run(
      `INSERT OR REPLACE INTO risk_policies
       (mode, risk_pct, daily_loss_limit_pct, max_open_positions,
        max_pending_intents, max_lot, news_pause_min, allowed_symbols, pending_json,
        max_total_open_risk_pct, max_drawdown_pct, user_saved_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      policyToParams(policy, userSavedAt),
    );
  }

  logRiskEvent(kind: string, detailJson: string, actor: string, ts: number = Date.now()): void {
    this.db.run(
      `INSERT INTO risk_events (id, ts, kind, detail_json, actor)
       VALUES (?, ?, ?, ?, ?)`,
      [`re-${randomUuid()}`, ts, kind, detailJson, actor],
    );
  }

  listRiskEvents(limit = 100): RiskEventRow[] {
    return this.db
      .all(
        `SELECT id, ts, kind, detail_json, actor FROM risk_events
         ORDER BY ts DESC, rowid DESC LIMIT ?`,
        [limit],
      )
      .map((row) => ({
        id: asStr(row["id"], ""),
        ts: asNum(row["ts"], 0),
        kind: asStr(row["kind"], ""),
        detailJson: asStr(row["detail_json"], ""),
        actor: asStr(row["actor"], ""),
      }));
  }
}

/* ------------------------------------------------------------------ */
/* SqlKillSwitchStore — KillSwitchStore cua @goldpulse/risk tren SQLite */
/* ------------------------------------------------------------------ */

/**
 * Kill switch ben: doc/ghi bang kill_switch_state (dong id = 1).
 * Khoi dong lai app van nho trang thai BAT (khong tu resume) — R3 §3.5.
 * load() tra null khi chua tung luu trang thai nao (theo interface
 * KillSwitchStore cua @goldpulse/risk); KillSwitch.isOn() coi null la TAT.
 */
export class SqlKillSwitchStore implements KillSwitchStore {
  constructor(private readonly db: SqlJsDb) {
    ensureExecutionSchema(db);
  }

  load(): KillSwitchState | null {
    const row = this.db.get("SELECT * FROM kill_switch_state WHERE id = 1");
    if (row === null) return null;
    return {
      enabled: asBool(row["enabled"]),
      enabledAtMs: asNumOrNull(row["enabled_at"]),
      enabledBy: asStr(row["enabled_by"], ""),
      reason: asStrOrNull(row["reason"]),
    };
  }

  save(state: KillSwitchState): void {
    this.db.run(
      `INSERT OR REPLACE INTO kill_switch_state
       (id, enabled, enabled_at, enabled_by, reason)
       VALUES (1, ?, ?, ?, ?)`,
      [state.enabled ? 1 : 0, state.enabledAtMs, state.enabledBy, state.reason],
    );
  }
}

/* ------------------------------------------------------------------ */
/* MemoryExecutionLog — bo nho, cho test service + fallback web         */
/* ------------------------------------------------------------------ */

/**
 * ExecutionStore trong bo nho — cung semantics voi SqlJsExecutionLog
 * (seed policy mac dinh giong nhau, INSERT OR REPLACE theo id/ticket).
 * Dung cho test tang service va fallback khi khong ghi duoc SQLite.
 */
export class MemoryExecutionLog implements ExecutionStore {
  private readonly intents = new Map<string, ExecutionIntent>();
  private readonly orderEvents: OrderEvent[] = [];
  private readonly positions = new Map<string, Position>();
  private readonly journal = new Map<string, JournalTrade>();
  private readonly policies = new Map<ExecutionMode, RiskPolicy>();
  private readonly riskEvents: RiskEventRow[] = [];

  constructor() {
    this.policies.set("PAPER", { ...DEFAULT_RISK_POLICY_PAPER });
    this.policies.set("LIVE", { ...DEFAULT_RISK_POLICY_LIVE });
  }

  ensureSchema(): void {
    // Bo nho khong co schema — no-op de giu cung interface.
  }

  saveIntent(intent: ExecutionIntent): void {
    this.intents.set(intent.id, { ...intent });
  }

  getIntent(id: string): ExecutionIntent | null {
    const found = this.intents.get(id);
    return found === undefined ? null : { ...found };
  }

  listIntents(
    filter: { mode?: ExecutionMode; state?: IntentState; symbol?: string } = {},
  ): ExecutionIntent[] {
    return [...this.intents.values()]
      .filter(
        (intent) =>
          (filter.mode === undefined || intent.mode === filter.mode) &&
          (filter.state === undefined || intent.state === filter.state) &&
          (filter.symbol === undefined || intent.symbol === filter.symbol),
      )
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
      .map((intent) => ({ ...intent }));
  }

  logOrderEvent(event: Omit<OrderEvent, "id">): OrderEvent {
    const saved: OrderEvent = { ...event, id: `ev-${randomUuid()}` };
    this.orderEvents.push(saved);
    return { ...saved };
  }

  listOrderEvents(intentId: string): OrderEvent[] {
    return this.orderEvents
      .filter((event) => event.intentId === intentId)
      .map((event) => ({ ...event }));
  }

  savePosition(pos: Position): void {
    this.positions.set(pos.ticket, { ...pos });
  }

  getPosition(ticket: string): Position | null {
    const found = this.positions.get(ticket);
    return found === undefined ? null : { ...found };
  }

  listOpenPositions(isPaper: boolean): Position[] {
    return [...this.positions.values()]
      .filter((pos) => pos.closedAt === null && pos.isPaper === isPaper)
      .sort((a, b) => a.openedAt - b.openedAt || a.ticket.localeCompare(b.ticket))
      .map((pos) => ({ ...pos }));
  }

  saveJournalTrade(trade: JournalTrade): void {
    this.journal.set(trade.id, { ...trade });
  }

  listJournalTrades(filter: { isPaper?: boolean; symbol?: string } = {}): JournalTrade[] {
    return [...this.journal.values()]
      .filter(
        (trade) =>
          (filter.isPaper === undefined || trade.isPaper === filter.isPaper) &&
          (filter.symbol === undefined || trade.symbol === filter.symbol),
      )
      .sort(
        (a, b) => a.entryTs - b.entryTs || a.createdAt - b.createdAt || a.id.localeCompare(b.id),
      )
      .map((trade) => ({ ...trade }));
  }

  getRiskPolicy(mode: ExecutionMode): RiskPolicy {
    const policy = this.policies.get(mode);
    if (policy === undefined) {
      throw new Error(`Không tìm thấy RiskPolicy cho mode ${mode}`);
    }
    return {
      ...policy,
      allowedSymbols: [...policy.allowedSymbols],
      pendingIncrease:
        policy.pendingIncrease === undefined || policy.pendingIncrease === null
          ? null
          : { ...policy.pendingIncrease },
    };
  }

  saveRiskPolicy(policy: RiskPolicy): void {
    // S3 §8.3 (Q-02): giu userSavedAt cu khi policy truyen vao khong
    // mang gia tri moi (giong ban SqlJs).
    const current = this.policies.get(policy.mode);
    const userSavedAt = policy.userSavedAt ?? current?.userSavedAt ?? null;
    this.policies.set(policy.mode, {
      ...policy,
      userSavedAt,
      allowedSymbols: [...policy.allowedSymbols],
      pendingIncrease:
        policy.pendingIncrease === undefined || policy.pendingIncrease === null
          ? null
          : { ...policy.pendingIncrease },
    });
  }

  logRiskEvent(kind: string, detailJson: string, actor: string, ts: number = Date.now()): void {
    this.riskEvents.push({
      id: `re-${randomUuid()}`,
      ts,
      kind,
      detailJson,
      actor,
    });
  }

  listRiskEvents(limit = 100): RiskEventRow[] {
    return [...this.riskEvents]
      .sort((a, b) => b.ts - a.ts)
      .slice(0, limit)
      .map((row) => ({ ...row }));
  }
}

/**
 * GHI CHU VE @goldpulse/risk THAT (da kiem chung truc tiep 30/11/2026):
 * - RiskPolicy that: {mode, riskPct, dailyLossLimitPct, maxOpenPositions,
 *   maxPendingIntents, maxLot (number|null), newsPauseMin, allowedSymbols}
 *   — KHONG co updatedAt; ten truong la riskPct / maxLot (khong phai
 *   riskPctPerTrade / maxLotPerTrade nhu ban dau du doan theo R3 §3.3).
 * - KillSwitchState that: {enabled, enabledAtMs, enabledBy: string,
 *   reason}; KillSwitchStore.load(): KillSwitchState | null.
 * - DEFAULT_RISK_POLICY_PAPER/LIVE: risk 1%, daily loss 2%, toi da 3 vi
 *   the, 1 Intent cho / symbol, news pause 15 phut, symbol
 *   XAUUSD/XAGUSD/BTCUSDT/ETHUSDT (giong nhau Paper/Live).
 * - SymbolSpec that chi co 9 truong (symbol, tickSize, tickValue,
 *   volumeMin/Max/Step, digits, stopsLevel, contractSize) — PositionTracker
 *   chi dung tickSize/tickValue nen khong bi anh huong.
 * Neu goi risk doi ten truong/kieu, chi can sua policyFromRow /
 * policyToParams / SqlKillSwitchStore o file nay — cac file khac cua
 * execution khong bi anh huong.
 */
