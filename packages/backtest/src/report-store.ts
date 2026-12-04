import type { CostModel, SqlJsDb, SqlRow } from "@goldpulse/core";
import { round6, sortedStringify } from "./fingerprint.js";
import type { K1Metrics } from "./metrics.js";
import { toISODate } from "./splits.js";

/**
 * Luu tru bao cao backtest — V11-5 §4.4.
 *
 * Bang `backtest_runs` da co tu G1 (id, strategy_version, symbol,
 * timeframe, period, data_source, costs_json, metrics_json,
 * created_at) nhung CHUA CO writer. PR2 them:
 * - 3 cot moi bang ALTER theo mau GD8 (khong migration moi):
 *   fill_model_version, data_fingerprint (co index — query duoc
 *   de TC-23 kiem trung lap), ambiguous_count.
 * - costs_json = CostModel (JSON, key sap xep); metrics_json =
 *   K1Metrics (so lam tron 6dp, key sap xep — TC-23 so chuoi).
 * - Bao cao cu KHONG tinh lai; moi bao cao ghi costModelVersion +
 *   fillModelVersion ("v1.0" cu / "v11.5.0" moi).
 *
 * Adapter SQLite (SqlJsBacktestReportStore) nhan SqlJsDb cua core
 * (chi type — khong them dependency). Wiring vao DesktopStorage
 * o buoc 9 (khi co UI lich su); PR2 cung cap interface + InMemory
 * + SqlJs adapter + ham ensure cot.
 */

export interface BacktestRunRecord {
  id: string;
  strategyVersion: string;
  symbol: string;
  timeframe: string;
  /** "YYYY-MM-DD/YYYY-MM-DD" (UTC) — khoang chay cua bao cao. */
  period: string;
  /** "demo" | "sqlite" | "fixture" | ... */
  dataSource: string;
  costModel: CostModel;
  /** "v11.5.0" (moi) | "v1.0" (bao cao cu, truoc V11-5). */
  fillModelVersion: string;
  dataFingerprint: string;
  ambiguousCount: number;
  metrics: K1Metrics;
  /** Epoch ms luc luu. */
  createdAt: number;
}

export interface BacktestReportStore {
  saveRun(run: BacktestRunRecord): void;
  getRun(id: string): BacktestRunRecord | null;
  listRuns(limit?: number): BacktestRunRecord[];
  /** Tim cac run cung du lieu (TC-23 kiem trung lap). */
  findByFingerprint(dataFingerprint: string): BacktestRunRecord[];
}

/** id on dinh theo fingerprint + thoi gian luu (saveRun upsert theo id). */
export function createBacktestRunId(dataFingerprint: string, createdAt: number): string {
  return `run-${dataFingerprint.slice(0, 12)}-${createdAt}`;
}

/** "YYYY-MM-DD/YYYY-MM-DD" (UTC) cho cot period. */
export function formatPeriod(fromTs: number, toTs: number): string {
  return `${toISODate(fromTs)}/${toISODate(toTs)}`;
}

/**
 * Dong gia dinh hien thi cua bao cao (§1.3 + L-01 QC PR1): de buoc 9
 * ve hop gia dinh day du. Dong funding luon co — funding/overnight
 * CHUA duoc mo hinh hoa (chi trong comment code o PR1, nay dua
 * vao day + ADR-0053).
 */
export function buildAssumptionLines(costModel: CostModel): string[] {
  const lines = [
    costModel.spread === null
      ? "Spread: — (không có dữ liệu spread)"
      : `Spread: ${costModel.spread}`,
    `Slippage: ${costModel.slippage} USD`,
    `Fee: ${costModel.feePerTrade} USD/vòng`,
    `Model ${costModel.version}`,
    "Chưa mô hình hóa funding/overnight",
    "Chi phí là ước tính khi chưa có dữ liệu thực",
  ];
  if (costModel.spread === null && costModel.slippage === 0 && costModel.feePerTrade === 0) {
    lines.push(
      "Chi phí = 0 theo giả định hiện tại (chưa có dữ liệu spread thực, slippage 0, phí 0)",
    );
  }
  return lines;
}

/** Ma hoa so khong huu han de luu JSON (JSON.stringify(Infinity) -> null se hong du lieu). */
function encodeNonFinite(value: unknown): unknown {
  if (typeof value === "number") {
    if (Number.isNaN(value)) throw new RangeError("[report-store] metrics chua NaN");
    if (value === Number.POSITIVE_INFINITY) return "+Infinity";
    if (value === Number.NEGATIVE_INFINITY) return "-Infinity";
    return round6(value);
  }
  if (Array.isArray(value)) return value.map((item) => encodeNonFinite(item));
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = encodeNonFinite(v);
    return out;
  }
  return value;
}

function decodeNonFinite(value: unknown): unknown {
  if (value === "+Infinity") return Number.POSITIVE_INFINITY;
  if (value === "-Infinity") return Number.NEGATIVE_INFINITY;
  if (Array.isArray(value)) return value.map((item) => decodeNonFinite(item));
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = decodeNonFinite(v);
    return out;
  }
  return value;
}

/** metrics -> JSON chuan: so lam tron 6dp, key sap xep (TC-23 so chuoi). */
export function metricsToJson(metrics: K1Metrics): string {
  return sortedStringify(encodeNonFinite(metrics));
}

/** JSON -> K1Metrics (khoi phuc ±Infinity); dong hong thi throw. */
export function metricsFromJson(json: string): K1Metrics {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("[report-store] metrics_json hong (khong phai JSON)");
  }
  const decoded = decodeNonFinite(parsed);
  if (typeof decoded !== "object" || decoded === null || Array.isArray(decoded)) {
    throw new Error("[report-store] metrics_json hong (khong phai object)");
  }
  const m = decoded as Record<string, unknown>;
  if (typeof m["totalTrades"] !== "number" || !Array.isArray(m["equityCurve"])) {
    throw new Error("[report-store] metrics_json hong (thieu truong K1)");
  }
  return decoded as K1Metrics;
}

export class InMemoryBacktestReportStore implements BacktestReportStore {
  private readonly runs = new Map<string, BacktestRunRecord>();

  saveRun(run: BacktestRunRecord): void {
    this.runs.set(run.id, run);
  }

  getRun(id: string): BacktestRunRecord | null {
    return this.runs.get(id) ?? null;
  }

  listRuns(limit = 50): BacktestRunRecord[] {
    return [...this.runs.values()]
      .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1))
      .slice(0, limit);
  }

  findByFingerprint(dataFingerprint: string): BacktestRunRecord[] {
    return [...this.runs.values()]
      .filter((r) => r.dataFingerprint === dataFingerprint)
      .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1));
  }
}

const EXTRA_COLUMNS: Array<{ name: string; ddl: string }> = [
  {
    name: "fill_model_version",
    ddl: "ALTER TABLE backtest_runs ADD COLUMN fill_model_version TEXT",
  },
  { name: "data_fingerprint", ddl: "ALTER TABLE backtest_runs ADD COLUMN data_fingerprint TEXT" },
  { name: "ambiguous_count", ddl: "ALTER TABLE backtest_runs ADD COLUMN ambiguous_count INTEGER" },
];

/**
 * Them 3 cot moi cho bang backtest_runs (mau GD8 — ensureExecutionSchema):
 * kiem PRAGMA table_info truoc, chi ALTER cot nao chua co; chay lai
 * an toan. Neu bang chua ton tai (migration G1 chua chay) thi khong
 * lam gi — bang do migration tao, khong tao o day.
 */
export function ensureBacktestRunsExtraColumns(db: SqlJsDb): void {
  const table = db.get(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'backtest_runs'",
  );
  if (table === null) return;
  const cols = db.all("PRAGMA table_info(backtest_runs)");
  const names = new Set(cols.map((c) => String(c["name"])));
  for (const col of EXTRA_COLUMNS) {
    if (!names.has(col.name)) db.exec(col.ddl);
  }
  db.exec(
    "CREATE INDEX IF NOT EXISTS idx_backtest_runs_fingerprint ON backtest_runs (data_fingerprint)",
  );
}

function recordFromRow(row: SqlRow): BacktestRunRecord {
  const costsJson = row["costs_json"];
  const metricsJson = row["metrics_json"];
  if (typeof costsJson !== "string" || typeof metricsJson !== "string") {
    throw new Error("[report-store] dong backtest_runs thieu costs_json/metrics_json");
  }
  let costModel: unknown;
  try {
    costModel = JSON.parse(costsJson);
  } catch {
    throw new Error("[report-store] costs_json hong (khong phai JSON)");
  }
  if (typeof costModel !== "object" || costModel === null) {
    throw new Error("[report-store] costs_json hong (khong phai object)");
  }
  return {
    id: String(row["id"]),
    strategyVersion: String(row["strategy_version"]),
    symbol: String(row["symbol"]),
    timeframe: String(row["timeframe"]),
    period: String(row["period"]),
    dataSource: String(row["data_source"]),
    costModel: costModel as CostModel,
    fillModelVersion:
      row["fill_model_version"] == null ? "v1.0" : String(row["fill_model_version"]),
    dataFingerprint: row["data_fingerprint"] == null ? "" : String(row["data_fingerprint"]),
    ambiguousCount: typeof row["ambiguous_count"] === "number" ? row["ambiguous_count"] : 0,
    metrics: metricsFromJson(metricsJson),
    createdAt: Number(row["created_at"]),
  };
}

export class SqlJsBacktestReportStore implements BacktestReportStore {
  constructor(private readonly db: SqlJsDb) {
    ensureBacktestRunsExtraColumns(db);
  }

  saveRun(run: BacktestRunRecord): void {
    this.db.run(
      `INSERT OR REPLACE INTO backtest_runs
        (id, strategy_version, symbol, timeframe, period, data_source,
         costs_json, metrics_json, created_at,
         fill_model_version, data_fingerprint, ambiguous_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        run.id,
        run.strategyVersion,
        run.symbol,
        run.timeframe,
        run.period,
        run.dataSource,
        sortedStringify(run.costModel),
        metricsToJson(run.metrics),
        run.createdAt,
        run.fillModelVersion,
        run.dataFingerprint,
        run.ambiguousCount,
      ],
    );
  }

  getRun(id: string): BacktestRunRecord | null {
    const row = this.db.get("SELECT * FROM backtest_runs WHERE id = ?", [id]);
    return row === null ? null : recordFromRow(row);
  }

  listRuns(limit = 50): BacktestRunRecord[] {
    return this.db
      .all("SELECT * FROM backtest_runs ORDER BY created_at DESC, id ASC LIMIT ?", [limit])
      .map((row) => recordFromRow(row));
  }

  findByFingerprint(dataFingerprint: string): BacktestRunRecord[] {
    return this.db
      .all(
        "SELECT * FROM backtest_runs WHERE data_fingerprint = ? ORDER BY created_at DESC, id ASC",
        [dataFingerprint],
      )
      .map((row) => recordFromRow(row));
  }
}
