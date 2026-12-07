import {
  HTF_RETENTION_DAYS,
  InMemoryCandleStore,
  InMemoryContractSpecStore,
  InMemoryCreditUsageStore,
  InMemoryDecisionEventsStore,
  InMemoryDiagnosticEventsStore,
  InMemoryHtfStore,
  InMemoryRiskAccountStore,
  SqlJsCandleStore,
  SqlJsContractSpecStore,
  SqlJsCreditUsageStore,
  SqlJsDecisionEventsStore,
  SqlJsDiagnosticEventsStore,
  SqlJsHtfStore,
  SqlJsRiskAccountStore,
  createSqlJsDb,
  loadSqlJs,
  migrateToLatest,
  retentionCutoff,
  utcDayKey,
  type CandleStore,
  type ContractSpecStore,
  type CreditUsageStore,
  type DecisionEventsStore,
  type DiagnosticEventsStore,
  type HtfCandleStore,
  type HtfTimeframe,
  type LoadSqlJsOptions,
  type RiskAccountStore,
  type SqlJsDb,
  type SqlJsStatic,
} from "@goldpulse/core";
import { AlertLog, SqlJsAlertLog } from "@goldpulse/alerts";
import {
  InMemoryBacktestReportStore,
  SqlJsBacktestReportStore,
  type BacktestReportStore,
} from "@goldpulse/backtest";
import {
  MemoryExecutionLog,
  SqlJsExecutionLog,
  SqlKillSwitchStore,
  type ExecutionStore,
} from "@goldpulse/execution";
import { MemoryKillSwitchStore, type KillSwitchStore } from "@goldpulse/risk";
import type { TauriInvokeFn } from "../credentials/tauriCredentialStore.js";
import { isTauriRuntime } from "../credentials/tauriCredentialStore.js";
import { InMemoryMt5Store, SqlJsMt5Store, type Mt5Store } from "./mt5-store.js";

/**
 * Kho ben SQLite cho desktop — Giai doan 6, nhom C (doc muc 10; ADR-0024).
 *
 * File: goldpulse.db trong %APPDATA%\GoldPulse\ (lenh Rust db_read /
 * db_write o apps/desktop/src-tauri/src/main.rs; khong co key nao
 * trong file nay — NFR-08). Frontend KHONG tu ghi file: moi thao tac
 * ben deu di qua invoke, giong CredentialStore (GD5).
 *
 * Mo hinh ghi: sql.js giu DB trong bo nho; moi mutation export toan
 * bo anh DB roi ghi qua db_write. De tranh ghi lai file ~44 MB moi
 * phut (180 ngay x 2 ma, do o ADR-0024), ghi desktop duoc debounce
 * 5 giay + flush khi dispose. Doi lai: neu app crash / mat dien
 * trong cua so debounce, toi da ~5 giay ghi gan nhat co the mat —
 * nen live se tai lai qua history() luc mo app (Hub preloadHistory),
 * con alert event thi mat that (ghi nhan o ADR-0024). Ban Node
 * (test) ghi dong bo ngay nen khong co cua so nay.
 *
 * Fallback: khong chay trong Tauri (ban web) hoac bat ky buoc mo nao
 * loi -> InMemoryCandleStore + AlertLog bo nho, kem ghi chu RO rang
 * de UI khong hua hen luu ben (khong mat lang le du lieu do nguoi
 * dung tao: ve/template da o localStorage, khong dung toi).
 */

/** Ghi file DB debounce: ghi som nhat sau moi lan doi. */
export const SQLITE_SAVE_DEBOUNCE_MS = 5_000;

/** File DB theo doc muc 10 (hien trong ghi chu luu tru). */
export const GOLDPULSE_DB_PATH_NOTE = "%APPDATA%\\GoldPulse\\goldpulse.db";

/** File DB ben qua lenh Tauri: doc 1 lan luc mo, ghi debounce + flush. */
export class TauriDbFile {
  private pending: Uint8Array | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> = Promise.resolve();
  private disposed = false;

  constructor(
    private readonly invokeFn: TauriInvokeFn,
    private readonly debounceMs: number = SQLITE_SAVE_DEBOUNCE_MS,
  ) {}

  /** Doc anh DB hien co (null neu chua co file). */
  async load(): Promise<Uint8Array | null> {
    const value = await this.invokeFn("db_read", {});
    if (Array.isArray(value)) return new Uint8Array(value as number[]);
    return null;
  }

  /** Ghi anh DB (debounce): goi sau moi mutation cua SqlJsDb. */
  save(bytes: Uint8Array): void {
    if (this.disposed) return;
    this.pending = bytes;
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush().catch(() => undefined);
    }, this.debounceMs);
  }

  /** Ghi ngay anh DB dang cho (neu co); resolve khi ghi xong. */
  async flush(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const bytes = this.pending;
    this.pending = null;
    if (bytes === null) return;
    const task = this.writing.then(() => this.invokeFn("db_write", { bytes: Array.from(bytes) }));
    // Ghi noi tiep nhau (khong ghi song song 2 anh) de anh moi nhat
    // khong bi anh cu ghi de.
    this.writing = task.then(
      () => undefined,
      () => undefined,
    );
    await task;
  }

  /** Huy timer debounce; flush() sau dispose la no-op. */
  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending = null;
  }
}

/** Kho app dang dung: ben (SQLite) hoac tam (bo nho) + ghi chu. */
export interface DesktopStorage {
  candles: CandleStore;
  /** Kho nen HTF da dong (V11-1b §3) — SQLite hoac bo nho. */
  htf: HtfCandleStore;
  /** Kho thong so hop dong (V11-1b §7.3) — SQLite hoac bo nho. */
  contractSpecs: ContractSpecStore;
  /** Kho nhat ky credit theo ngay (V11-3 §3.2, L-07) — SQLite hoac bo nho. */
  creditUsage: CreditUsageStore;
  /** Kho su kien chan doan (hotfix WS §5.2, migration v4) — SQLite hoac bo nho. */
  diagnosticEvents: DiagnosticEventsStore;
  /** Kho decision_events + trade_plans (V11-4b §6, migration v5) — SQLite hoac bo nho. */
  decisionEvents: DecisionEventsStore;
  /** Kho risk_accounts + risk_config_log (V11-4b §6, migration v5) — SQLite hoac bo nho. */
  riskAccounts: RiskAccountStore;
  alertLog: AlertLog;
  /** Kho lenh/vi the/journal/risk (GD8) — SQLite hoac bo nho. */
  execution: ExecutionStore;
  /** Kho lich su backtest (V11-5 §4.4, buoc 9) — SQLite hoac bo nho. */
  backtestReports: BacktestReportStore;
  /** Kho MT5 (S3 §8, buoc 6) — SQLite hoac bo nho. */
  mt5: Mt5Store;
  /** Kho trang thai kill switch (GD8) — SQLite hoac bo nho. */
  killSwitchStore: KillSwitchStore;
  /** true = SQLite mo duoc, du lieu con sau khi tat app. */
  durable: boolean;
  /** Ghi chu noi luu tru (UI hien khi khong ben / khi co loi). */
  note: string;
  /** Ghi ngay du lieu dang cho (ben moi co tac dung). */
  flush: () => Promise<void>;
  /** Dong DB (giai phong bo nho WASM). */
  close: () => void;
}

export interface OpenDesktopStorageOptions {
  invokeFn?: TauriInvokeFn;
  /** Tiem cho test; mac dinh doc __TAURI_INTERNALS__ that. */
  isTauri?: boolean;
  /** Tiem cho test (Node khong can wasm URL); mac dinh loadSqlJs cua core. */
  loadSqlJsFn?: (options: LoadSqlJsOptions) => Promise<SqlJsStatic>;
  /** URL file wasm; mac dinh import dong `?url` (chi chay trong Tauri). */
  wasmUrl?: string;
  debounceMs?: number;
  /** Tiem cho test (moc prune 180 ngay); mac dinh Date.now(). */
  nowMs?: number;
}

/** Invoke mac dinh: import luoi @tauri-apps/api/core (web van build duoc). */
async function defaultInvoke(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(cmd, args);
}

function memoryStorage(note: string): DesktopStorage {
  return {
    candles: new InMemoryCandleStore(),
    htf: new InMemoryHtfStore(),
    contractSpecs: new InMemoryContractSpecStore(),
    creditUsage: new InMemoryCreditUsageStore(),
    diagnosticEvents: new InMemoryDiagnosticEventsStore(),
    decisionEvents: new InMemoryDecisionEventsStore(),
    riskAccounts: new InMemoryRiskAccountStore(),
    alertLog: new AlertLog(),
    execution: new MemoryExecutionLog(),
    backtestReports: new InMemoryBacktestReportStore(),
    mt5: new InMemoryMt5Store(),
    killSwitchStore: new MemoryKillSwitchStore(),
    durable: false,
    note,
    flush: () => Promise.resolve(),
    close: () => undefined,
  };
}

/**
 * Mo kho luu tru cua app. Ban web hoac loi mo SQLite -> fallback bo
 * nho kem ghi chu ro (khong throw). Chi mo 1 lan luc khoi dong engine.
 */
export async function openDesktopStorage(
  opts: OpenDesktopStorageOptions = {},
): Promise<DesktopStorage> {
  const isTauri = opts.isTauri ?? isTauriRuntime();
  if (!isTauri) {
    return memoryStorage(
      "Chạy bản web — chưa có file goldpulse.db: dữ liệu chỉ giữ trong phiên, tắt tab là mất.",
    );
  }
  const invokeFn = opts.invokeFn ?? defaultInvoke;
  const loadFn = opts.loadSqlJsFn ?? loadSqlJs;
  let file: TauriDbFile | null = null;
  let db: SqlJsDb | null = null;
  try {
    const wasmUrl = opts.wasmUrl ?? (await import("sql.js/dist/sql-wasm.wasm?url")).default;
    const sqlJs = await loadFn({ locateFile: () => wasmUrl });
    file = new TauriDbFile(invokeFn, opts.debounceMs ?? SQLITE_SAVE_DEBOUNCE_MS);
    const bytes = await file.load();
    db = createSqlJsDb(sqlJs, bytes);
    db.onPersist = (exported) => file?.save(exported);
    // V11-1b §1.4: chay migration TRUOC khi tao store — lan dau goi
    // tren DB v0.1.0 (user_version 0) thi G1 ap dung roi toi V2
    // (tao candles_htf + contract_specs); du lieu M1 cu giu nguyen.
    // Loi migration -> roi vao catch -> fallback bo nho (khong throw).
    migrateToLatest(db);
    const candles = new SqlJsCandleStore(db);
    const nowMs = opts.nowMs ?? Date.now();
    const pruned = candles.prune(retentionCutoff(nowMs));
    // V11-3 §3.2 (L-07): prune nhat ky credit — giu 30 ngay gan nhat
    // (hom nay + 29 ngay truoc); du cho doi chieu M7 + chan doan.
    candles.pruneCreditUsage(utcDayKey(nowMs - 29 * 86_400_000));
    // V11-1b §3.3: prune HTF theo tung khung (H1 1 nam / H4 2 nam / D1 5 nam).
    const htfTfs: HtfTimeframe[] = ["H1", "H4", "D1"];
    for (const tf of htfTfs) {
      candles.pruneHtf(tf, retentionCutoff(nowMs, HTF_RETENTION_DAYS[tf]));
    }
    const alertLog = new SqlJsAlertLog(db);
    const note =
      `Lưu bền SQLite — ${GOLDPULSE_DB_PATH_NOTE} (dữ liệu còn sau khi tắt app).` +
      (pruned > 0 ? ` Đã dọn ${pruned} nến cũ hơn 180 ngày.` : "");
    const dbRef = db;
    const fileRef = file;
    return {
      candles,
      htf: new SqlJsHtfStore(candles),
      contractSpecs: new SqlJsContractSpecStore(candles),
      creditUsage: new SqlJsCreditUsageStore(candles),
      diagnosticEvents: new SqlJsDiagnosticEventsStore(db),
      decisionEvents: new SqlJsDecisionEventsStore(candles),
      riskAccounts: new SqlJsRiskAccountStore(candles),
      alertLog,
      execution: new SqlJsExecutionLog(db),
      backtestReports: new SqlJsBacktestReportStore(db),
      mt5: new SqlJsMt5Store(db),
      killSwitchStore: new SqlKillSwitchStore(db),
      durable: true,
      note,
      flush: () => fileRef.flush(),
      close: () => {
        fileRef.dispose();
        dbRef.close();
      },
    };
  } catch (err) {
    try {
      file?.dispose();
    } catch {
      // Bo qua loi don dep khi mo that bai.
    }
    try {
      db?.close();
    } catch {
      // Bo qua loi don dep khi mo that bai.
    }
    const message = err instanceof Error ? err.message : "lỗi không rõ";
    return memoryStorage(
      `Không mở được SQLite (${message}) — dùng bộ nhớ tạm, tắt app là mất dữ liệu.`,
    );
  }
}
