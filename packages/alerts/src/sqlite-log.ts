import type { SqlJsDb, SqlRow, SqlValue } from "@goldpulse/core";
import { AlertLog, type AlertLogEntry } from "./log.js";
import type { AlertChannel, AlertEventStage, AlertSide } from "./types.js";

/**
 * Nhat ky canh bao ben bang SQLite (sql.js) — Giai doan 6, nhom C
 * (doc muc 10, bang alert_events; ADR-0024). Ghi 1 dong cho moi lan
 * PRE / CONFIRM / CANCEL (giong AlertLog GD4) va cap nhat
 * deliveredChannels khi Dispatcher gui that (GD4). Thong ke GD5
 * (computeAlertStats) doc tu list() nen tu dong con nguyen sau khi
 * mo lai app — khong con reset khi tat app nhu ban bo nho.
 *
 * Schema mo rong so voi muc 10: them symbol/side/timeframe
 * denormalize (da co tu GD5 de RightPanel hien truc tiep) va note,
 * de 1 dong DB la du cho thong ke ma khong can tra rule. payload_json
 * luu payload goc (JSON); delivered_channels luu mang kenh (JSON).
 * Thu tu ghi duoc giu bang rowid cua SQLite (ORDER BY rowid).
 */

/** DDL bang alert_events (idempotent — goi moi lan mo DB). */
export const ALERT_EVENTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS alert_events (
  id TEXT PRIMARY KEY,
  rule_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  bar_ts INTEGER NOT NULL,
  fired_at INTEGER NOT NULL,
  price REAL NOT NULL,
  symbol TEXT,
  side TEXT,
  timeframe TEXT,
  note TEXT,
  payload_json TEXT,
  delivered_channels TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_alert_events_fired_at ON alert_events (fired_at);
`;

export function ensureAlertEventsSchema(db: SqlJsDb): void {
  db.exec(ALERT_EVENTS_SCHEMA);
}

function str(value: SqlValue | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function parseChannels(raw: SqlValue | undefined): AlertChannel[] {
  if (typeof raw !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: AlertChannel[] = [];
    for (const v of parsed) {
      if (v === "popup" || v === "sound" || v === "toast" || v === "telegram") out.push(v);
    }
    return out;
  } catch {
    return [];
  }
}

function parsePayload(
  raw: SqlValue | undefined,
): Record<string, string | number | boolean> | undefined {
  if (typeof raw !== "string" || raw === "") return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    return parsed as Record<string, string | number | boolean>;
  } catch {
    return undefined;
  }
}

/** Chuyen 1 dong alert_events thanh AlertLogEntry. */
export function alertEventRowToEntry(row: SqlRow): AlertLogEntry {
  const entry: AlertLogEntry = {
    id: String(row["id"]),
    ruleId: String(row["rule_id"]),
    stage: String(row["stage"]) as AlertEventStage,
    barTs: typeof row["bar_ts"] === "number" ? row["bar_ts"] : 0,
    firedAt: typeof row["fired_at"] === "number" ? row["fired_at"] : 0,
    price: typeof row["price"] === "number" ? row["price"] : 0,
    deliveredChannels: parseChannels(row["delivered_channels"]),
  };
  const symbol = str(row["symbol"]);
  if (symbol !== undefined) entry.symbol = symbol;
  const side = str(row["side"]);
  if (side === "BUY" || side === "SELL") entry.side = side as AlertSide;
  const timeframe = str(row["timeframe"]);
  if (timeframe !== undefined) entry.timeframe = timeframe;
  const note = str(row["note"]);
  if (note !== undefined) entry.note = note;
  const payload = parsePayload(row["payload_json"]);
  if (payload !== undefined) entry.payload = payload;
  return entry;
}

/** Doc toan bo entry da luu (theo thu tu ghi). */
export function loadAlertEntries(db: SqlJsDb): AlertLogEntry[] {
  ensureAlertEventsSchema(db);
  return db
    .all(
      `SELECT id, rule_id, stage, bar_ts, fired_at, price, symbol, side,
              timeframe, note, payload_json, delivered_channels
       FROM alert_events ORDER BY rowid ASC`,
    )
    .map(alertEventRowToEntry);
}

export interface SqlJsAlertLogOptions {
  /**
   * Goi khi ghi DB loi. Mac dinh: bo qua lang le — ghi log khong duoc
   * lam hong luong canh bao (GD4); entry van nam trong bo nho.
   */
  onPersistError?: (err: unknown) => void;
}

/**
 * AlertLog ben: moi add()/markDelivered() ghi xuong SQLite (qua
 * SqlJsDb.onPersist -> ghi file). Khoi tao nap lai cac entry cu tu DB
 * vao bo nho de list()/thong ke thay ngay khong can doc lai DB.
 */
export class SqlJsAlertLog extends AlertLog {
  private readonly onPersistError?: (err: unknown) => void;

  constructor(
    private readonly db: SqlJsDb,
    opts: SqlJsAlertLogOptions = {},
  ) {
    super();
    this.onPersistError = opts.onPersistError;
    for (const entry of loadAlertEntries(db)) super.add(entry);
  }

  add(entry: AlertLogEntry): AlertLogEntry {
    const saved = super.add(entry);
    try {
      this.db.run(
        `INSERT OR REPLACE INTO alert_events
         (id, rule_id, stage, bar_ts, fired_at, price, symbol, side,
          timeframe, note, payload_json, delivered_channels)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          saved.id,
          saved.ruleId,
          saved.stage,
          saved.barTs,
          saved.firedAt,
          saved.price,
          saved.symbol ?? null,
          saved.side ?? null,
          saved.timeframe ?? null,
          saved.note ?? null,
          saved.payload !== undefined ? JSON.stringify(saved.payload) : null,
          JSON.stringify(saved.deliveredChannels),
        ],
      );
    } catch (err) {
      this.onPersistError?.(err);
    }
    return saved;
  }

  markDelivered(eventId: string, channels: AlertChannel[]): boolean {
    const ok = super.markDelivered(eventId, channels);
    if (!ok) return false;
    try {
      this.db.run(`UPDATE alert_events SET delivered_channels = ? WHERE id = ?`, [
        JSON.stringify(channels),
        eventId,
      ]);
    } catch (err) {
      this.onPersistError?.(err);
    }
    return true;
  }
}

/**
 * Migration tu log cu (vd. AlertLog bo nho) sang log dich.
 * Tra ve so entry da sao chep. Ghi de theo id nen chay lai an toan.
 */
export function migrateAlertLog(source: AlertLog, target: SqlJsAlertLog): number {
  const entries = source.list();
  for (const entry of entries) target.add(entry);
  return entries.length;
}
