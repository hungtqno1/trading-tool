/**
 * Hach toan credit API theo ngay (V11-1, L3 — R7 V11-01..16, thiet ke
 * R3 §1.4).
 *
 * Han 800 credits/ngay la cua Twelve Data Basic Free. Ledger chi dem
 * so credit da ghi nhan — no khong goi API, khong biet so du that
 * tren tai khoan (Twelve Data khong co endpoint so du). So du hien
 * thi o UI (V11-3) la UOC TINH tu ledger nay.
 *
 * Chi phi (theo tai lieu R7 / thiet ke §1.4):
 * - WS: 1 credit/symbol (moi lan subscribe).
 * - REST history (cold start / va gap): 1 credit/lan goi (V12-04: 5 la cua /time_series/cross, khong dung).
 * - REST /quote (dong bo gio server): 1 credit/lan goi.
 * Provider khac (Binance mien phi, AllTick han rieng) co chi phi 0
 * doi voi han Twelve Data nay — ledger van ghi duoc neu goi record()
 * truc tiep voi credits > 0.
 *
 * Ngay tinh theo UTC (han ngay cua Twelve Data reset 00:00 UTC).
 */

/** Han credits/ngay cua Twelve Data Basic Free. */
export const TWELVE_DATA_DAILY_CAP = 800;

/** Canh bao khi so du uoc tinh con <= so nay (cau hinh duoc qua Hub). */
export const CREDIT_WARN_REMAINING_DEFAULT = 100;

/** Chi phi WS: 1 credit/symbol. */
export const WS_CREDITS_PER_SYMBOL = 1;
/** Chi phi REST history (/time_series): 1 credit/symbol/lan goi — theo tai lieu chinh thuc Twelve Data (twelvedata.com/docs/market-data). So 5 la cua /time_series/cross, provider khong dung (V12-04). */
export const REST_HISTORY_CREDITS_PER_CALL = 1;
/** Chi phi REST /quote: 1 credit/lan goi. */
export const REST_QUOTE_CREDITS_PER_CALL = 1;

/** Loai goi API de tra chi phi theo bang tren. */
export type CreditCallKind = "ws-subscribe" | "history" | "quote";

/**
 * Chi phi (credits) cua 1 lan goi theo provider + loai goi.
 * Chi Twelve Data co chi phi doi voi han 800/ngay; provider khac
 * tra 0 (han rieng / mien phi, khong tinh vao han nay).
 */
export function creditCost(providerId: string, kind: CreditCallKind): number {
  if (providerId !== "twelvedata") return 0;
  if (kind === "ws-subscribe") return WS_CREDITS_PER_SYMBOL;
  if (kind === "history") return REST_HISTORY_CREDITS_PER_CALL;
  return REST_QUOTE_CREDITS_PER_CALL;
}

/** Khoa ngay UTC "YYYY-MM-DD" (han ngay reset 00:00 UTC). */
export function utcDayKey(atMs: number): string {
  const d = new Date(atMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export interface CreditUsage {
  /** Tong credit da dung trong ngay (theo ledger). */
  used: number;
  /** So du uoc tinh = cap - used (co the am neu vuot). */
  remaining: number;
  /** Han ngay ap dung. */
  cap: number;
  /** true khi remaining <= nguong canh bao. */
  nearCap: boolean;
  /** true khi used >= cap. */
  exceeded: boolean;
}

/** So nhat ky credit theo ngay, theo provider. */
export interface CreditUsageStore {
  /** So credit da dung cua provider trong ngay (khoa YYYY-MM-DD UTC); 0 khi chua co. */
  load(providerId: string, dayUtc: string): number;
  /** Ghi de so credit da dung cua provider trong ngay. */
  save(providerId: string, dayUtc: string, used: number): void;
  /** Xoa toan bo nhat ky (chi dung cho test / reset). */
  clear?(): void;
}

/**
 * CreditUsageStore trong bo nho — dung cho test + fallback khi
 * SQLite chua mo (V11-3, L-07). entries() phuc vu migration sang
 * SQLite luc mo kho (engine cong gia tri bo nho vao SQLite roi
 * doi dich — khong mat credit da ghi truoc khi kho mo xong).
 */
export class InMemoryCreditUsageStore implements CreditUsageStore {
  private readonly byKey = new Map<string, number>();

  private key(providerId: string, dayUtc: string): string {
    return `${providerId}|${dayUtc}`;
  }

  load(providerId: string, dayUtc: string): number {
    return this.byKey.get(this.key(providerId, dayUtc)) ?? 0;
  }

  save(providerId: string, dayUtc: string, used: number): void {
    this.byKey.set(this.key(providerId, dayUtc), used);
  }

  clear(): void {
    this.byKey.clear();
  }

  /** Tat ca muc da luu (provider, ngay UTC, so da dung) — de migration. */
  entries(): { providerId: string; dayUtc: string; used: number }[] {
    const out: { providerId: string; dayUtc: string; used: number }[] = [];
    for (const [key, used] of this.byKey) {
      const sep = key.indexOf("|");
      out.push({
        providerId: key.slice(0, sep),
        dayUtc: key.slice(sep + 1),
        used,
      });
    }
    return out;
  }
}

/**
 * Adapter CreditUsageStore chuyen doi duoc (V11-3 §3.2, L-07) — mau
 * SwitchableAlertLog (GD6): luc dau ghi bo nho, khi SQLite mo xong
 * thi chuyen sang ban ben ma khong doi tham chieu cua ledger/Hub.
 * switchTo() migration gia tri trong bo nho sang store moi (lay max
 * tung khoa — khong mat credit neu phien da ghi truoc khi doi).
 * Ledger van giu Map lam nguon thu 2 (max 2 nguon o record/usedOn)
 * nen ke ca khi migration thieu, lan record() sau cung khoi phuc
 * dung so. Chi doi 1 lan trong doi song engine (bo nho -> SQLite);
 * doi lai ve bo nho khong duoc ho tro.
 */
export class SwitchableCreditUsageStore implements CreditUsageStore {
  private readonly memory = new InMemoryCreditUsageStore();
  private target: CreditUsageStore;

  constructor() {
    this.target = this.memory;
  }

  load(providerId: string, dayUtc: string): number {
    return this.target.load(providerId, dayUtc);
  }

  save(providerId: string, dayUtc: string, used: number): void {
    this.target.save(providerId, dayUtc, used);
  }

  clear(): void {
    this.target.clear?.();
    if (this.target !== this.memory) this.memory.clear();
  }

  /** Chuyen sang store ben (SQLite) + migration gia tri bo nho sang. */
  switchTo(next: CreditUsageStore): void {
    if (next === this.target) return;
    for (const e of this.memory.entries()) {
      const prev = next.load(e.providerId, e.dayUtc);
      if (e.used > prev) next.save(e.providerId, e.dayUtc, e.used);
    }
    this.target = next;
  }

  /** true khi dang ghi xuong store ben (da switch khoi bo nho). */
  get isDurable(): boolean {
    return this.target !== this.memory;
  }
}

/** So nhat ky credit theo ngay, theo provider. */
export class CreditLedger {
  private readonly byDay = new Map<string, number>();
  private readonly store?: CreditUsageStore;

  /**
   * opts.store (V11-3, L-07): khi co store, ledger doc/ghi qua
   * store de so lieu song qua restart app. Store la nguon that
   * khi doc (uu tien hon Map bo nho) — ledger moi + cung store
   * doc duoc so da dung truoc do; ghi luon luu ca Map lan store.
   * Loi ghi store KHONG throw (giu Map lam su that bo nho — hanh
   * vi cu khi chua co store); ban SQLite van dong bo o lan ghi sau.
   */
  constructor(opts?: { store?: CreditUsageStore }) {
    this.store = opts?.store;
  }

  private key(providerId: string, dayKey: string): string {
    return `${providerId}|${dayKey}`;
  }

  /**
   * Ghi nhan credit da dung. credits phai la so huu han >= 0.
   * Tra ve tong da dung cua provider trong ngay do sau khi ghi.
   */
  record(providerId: string, symbol: string, credits: number, atMs: number = Date.now()): number {
    if (typeof providerId !== "string" || providerId === "") {
      throw new Error("providerId phai la chuoi khong rong");
    }
    if (typeof symbol !== "string" || symbol === "") {
      throw new Error("symbol phai la chuoi khong rong");
    }
    if (!Number.isFinite(credits) || credits < 0) {
      throw new Error(`credits phai la so huu han >= 0, nhan duoc: ${credits}`);
    }
    const dayKey = utcDayKey(atMs);
    const k = this.key(providerId, dayKey);
    // V11-3 (L-07): doc tu store truoc (nguon that ben) — Map chi
    // la bo dem trong phien; ledger moi + cung store doc dung so cu.
    // Lay max 2 nguon de khong mat credit neu 1 lan ghi store loi
    // (Map giu so cao hon) hoac ledger moi (store giu so cao hon).
    const base = Math.max(this.store?.load(providerId, dayKey) ?? 0, this.byDay.get(k) ?? 0);
    const next = base + credits;
    this.byDay.set(k, next);
    if (this.store !== undefined) {
      try {
        this.store.save(providerId, dayKey, next);
      } catch {
        // Ghi ben loi: giu Map lam su that trong phien (hanh vi cu);
        // lan ghi sau se thu lai. Khong throw de khong vo Hub.start.
      }
    }
    return next;
  }

  /** Tong credit da dung cua provider trong 1 ngay (khoa YYYY-MM-DD UTC). */
  usedOn(providerId: string, dayKey: string): number {
    // V11-3 (L-07): max 2 nguon nhu record() — khong mat credit
    // khi 1 lan ghi store loi hoac ledger moi + cung store.
    return Math.max(
      this.store?.load(providerId, dayKey) ?? 0,
      this.byDay.get(this.key(providerId, dayKey)) ?? 0,
    );
  }

  /** Tong credit da dung cua provider trong ngay chua atMs (mac dinh hien tai). */
  usedToday(providerId: string, atMs: number = Date.now()): number {
    return this.usedOn(providerId, utcDayKey(atMs));
  }

  /** So du uoc tinh trong ngay = cap - used (co the am). */
  remainingToday(providerId: string, cap: number, atMs: number = Date.now()): number {
    return cap - this.usedToday(providerId, atMs);
  }

  /** Tong hop su dung trong ngay cho UI trang thai (V11-3) + canh bao. */
  usageToday(
    providerId: string,
    cap: number,
    warnRemaining: number = CREDIT_WARN_REMAINING_DEFAULT,
    atMs: number = Date.now(),
  ): CreditUsage {
    const used = this.usedToday(providerId, atMs);
    const remaining = cap - used;
    return {
      used,
      remaining,
      cap,
      nearCap: remaining <= warnRemaining,
      exceeded: used >= cap,
    };
  }

  /** true khi so du uoc tinh con <= nguong canh bao. */
  isNearCap(
    providerId: string,
    cap: number,
    warnRemaining: number = CREDIT_WARN_REMAINING_DEFAULT,
    atMs: number = Date.now(),
  ): boolean {
    return this.usageToday(providerId, cap, warnRemaining, atMs).nearCap;
  }

  /** true khi da dung >= cap trong ngay. */
  isExceeded(providerId: string, cap: number, atMs: number = Date.now()): boolean {
    return this.usedToday(providerId, atMs) >= cap;
  }

  /** Xoa toan bo nhat ky (dung cho test) — xoa ca store neu co. */
  clear(): void {
    this.byDay.clear();
    this.store?.clear?.();
  }
}
