import type { SqlJsDb, SqlValue } from "./sqlite-db.js";
import type { DiagnosticEvent, DiagnosticEventKind } from "./types.js";

/**
 * Kho su kien chan doan — hotfix WS (ADR-0050 §5.2).
 *
 * Duong ghi (mau CreditUsageStore V11-3): engine ghi qua
 * SwitchableDiagnosticEventsStore (bo nho -> SQLite khi storage mo
 * xong); DesktopStorage.diagnosticEvents giu ban ben. Khong them
 * Rust command, khong log file, khong viewer UI trong hotfix.
 *
 * Khong cot nao chua key/secret/token (code/reason dong socket,
 * thong tin chart — khong mang credential).
 */

/** So dong toi da giu trong bang diagnostic_events (prune khi insert). */
export const DIAGNOSTIC_EVENTS_KEEP = 200;

/** Kho su kien chan doan (hotfix WS, ADR-0050 §5.2). */
export interface DiagnosticEventsStore {
  /** Ghi 1 su kien (id tu tang — caller khong truyen id). */
  record(event: Omit<DiagnosticEvent, "id">): void;
  /** N dong gan nhat, moi nhat truoc (limit <= 0 → rong). */
  recent(limit: number): DiagnosticEvent[];
  /** Giu toi da `keep` dong gan nhat (mac dinh DIAGNOSTIC_EVENTS_KEEP). */
  prune(keep?: number): void;
  /** Xoa toan bo (chi dung cho test / reset). */
  clear?(): void;
}

function num(value: SqlValue | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function str(value: SqlValue | undefined): string {
  return typeof value === "string" ? value : "";
}

/**
 * DiagnosticEventsStore trong bo nho — dung cho test + fallback khi
 * SQLite chua mo (mau InMemoryCreditUsageStore, V11-3 L-07).
 * record() prune ve 200 dong gan nhat nhu ban ben.
 */
export class InMemoryDiagnosticEventsStore implements DiagnosticEventsStore {
  private readonly events: DiagnosticEvent[] = [];
  private nextId = 1;

  record(event: Omit<DiagnosticEvent, "id">): void {
    this.events.push({ ...event, id: this.nextId });
    this.nextId += 1;
    this.prune();
  }

  recent(limit: number): DiagnosticEvent[] {
    if (!Number.isFinite(limit) || limit <= 0) return [];
    const n = Math.floor(limit);
    return this.events.slice(-n).reverse();
  }

  prune(keep: number = DIAGNOSTIC_EVENTS_KEEP): void {
    const k = Math.max(0, Math.floor(keep));
    if (this.events.length > k) this.events.splice(0, this.events.length - k);
  }

  clear(): void {
    this.events.length = 0;
    this.nextId = 1;
  }

  /** Tat ca muc da luu (theo thu tu ghi) — de migration sang store ben. */
  entries(): DiagnosticEvent[] {
    return this.events.map((e) => ({ ...e }));
  }
}

/**
 * DiagnosticEventsStore tren SQLite (bang diagnostic_events,
 * migration v4). Ghi dong bo qua SqlJsDb nhu SqlJsAlertLog /
 * SqlJsExecutionLog — moi record() prune ve 200 dong gan nhat.
 */
export class SqlJsDiagnosticEventsStore implements DiagnosticEventsStore {
  constructor(private readonly db: SqlJsDb) {}

  record(event: Omit<DiagnosticEvent, "id">): void {
    this.db.run(`INSERT INTO diagnostic_events (ts, kind, detail) VALUES (?, ?, ?)`, [
      event.ts,
      event.kind,
      event.detail,
    ]);
    this.prune();
  }

  recent(limit: number): DiagnosticEvent[] {
    if (!Number.isFinite(limit) || limit <= 0) return [];
    return this.db
      .all(`SELECT id, ts, kind, detail FROM diagnostic_events ORDER BY id DESC LIMIT ?`, [
        Math.floor(limit),
      ])
      .map((r) => ({
        id: num(r["id"]),
        ts: num(r["ts"]),
        kind: str(r["kind"]) as DiagnosticEventKind,
        detail: str(r["detail"]),
      }));
  }

  prune(keep: number = DIAGNOSTIC_EVENTS_KEEP): void {
    const k = Math.max(0, Math.floor(keep));
    this.db.run(
      `DELETE FROM diagnostic_events WHERE id NOT IN (
         SELECT id FROM diagnostic_events ORDER BY id DESC LIMIT ?
       )`,
      [k],
    );
  }

  clear(): void {
    this.db.run(`DELETE FROM diagnostic_events`);
  }
}

/**
 * Adapter DiagnosticEventsStore chuyen doi duoc (mau
 * SwitchableCreditUsageStore, V11-3 L-07): luc dau ghi bo nho, khi
 * SQLite mo xong thi chuyen sang ban ben ma khong doi tham chieu
 * cua engine. switchTo() ghi lai cac event trong bo nho sang store
 * moi (theo thu tu ghi — khong mat su kien chan doan truoc khi kho
 * mo xong). Chi doi 1 lan trong doi song engine (bo nho -> SQLite);
 * doi lai ve bo nho khong duoc ho tro.
 */
export class SwitchableDiagnosticEventsStore implements DiagnosticEventsStore {
  private readonly memory = new InMemoryDiagnosticEventsStore();
  private target: DiagnosticEventsStore;

  constructor() {
    this.target = this.memory;
  }

  record(event: Omit<DiagnosticEvent, "id">): void {
    this.target.record(event);
  }

  recent(limit: number): DiagnosticEvent[] {
    return this.target.recent(limit);
  }

  prune(keep?: number): void {
    this.target.prune(keep);
  }

  clear(): void {
    this.target.clear?.();
    if (this.target !== this.memory) this.memory.clear();
  }

  /** Chuyen sang store ben (SQLite) + migration event bo nho sang. */
  switchTo(next: DiagnosticEventsStore): void {
    if (next === this.target) return;
    for (const e of this.memory.entries()) {
      next.record({ ts: e.ts, kind: e.kind, detail: e.detail });
    }
    this.target = next;
  }

  /** true khi dang ghi xuong store ben (da switch khoi bo nho). */
  get isDurable(): boolean {
    return this.target !== this.memory;
  }
}
