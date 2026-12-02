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
export class CreditLedger {
  private readonly byDay = new Map<string, number>();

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
    const k = this.key(providerId, utcDayKey(atMs));
    const next = (this.byDay.get(k) ?? 0) + credits;
    this.byDay.set(k, next);
    return next;
  }

  /** Tong credit da dung cua provider trong 1 ngay (khoa YYYY-MM-DD UTC). */
  usedOn(providerId: string, dayKey: string): number {
    return this.byDay.get(this.key(providerId, dayKey)) ?? 0;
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

  /** Xoa toan bo nhat ky (dung cho test). */
  clear(): void {
    this.byDay.clear();
  }
}
