/**
 * Hang doi credit — V11-1b §5.1 (D-29, thiet ke R3).
 *
 * Token bucket, refill lien tuc 8 token/phut (8/60 token/giay),
 * bucket toi da 8 token. `acquire(1)` truoc moi request REST cua
 * provider bi gioi han. Dat o tang fetch (khong dat o Hub) vi Hub
 * khong goi HTTP truc tiep — moi call REST di qua fetchJson nen
 * chi tang fetch la diem choke duy nhat (ke ca IngestionService
 * va poll bac).
 *
 * Pham vi ap dung: CHI twelvedata (gioi han 8 credits/phut da
 * xac minh). Binance mien phi, AllTick co han rieng — KHONG
 * throttle mac dinh; them provider khac chi bang 1 dong config
 * khi co bang chung ve han cua no.
 *
 * Tach bach ledger vs queue: ledger (CreditLedger, V11-1) la KE
 * TOAN — ghi nhan da tieu bao nhieu; queue la DIEU TIET — chan
 * goi qua nhanh. Hai thu khac nhau, test rieng, khong gop.
 *
 * Thuan TS, khong goi mang. Dong ho + sleep tiem duoc de test
 * bang dong ho gia (khong sleep that trong test).
 */
export interface CreditQueueConfig {
  /** So credit toi da moi phut (= suc chua bucket). Phai la so nguyen > 0. */
  creditsPerMinute: number;
}

export class CreditQueue {
  private readonly capacity: number;
  private readonly refillPerMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private tokens: number;
  private lastRefillMs: number;
  /** Chuoi FIFO: acquire sau chi chay khi acquire truoc xong. */
  private tail: Promise<void> = Promise.resolve();

  constructor(
    config: CreditQueueConfig,
    opts?: { now?: () => number; sleep?: (ms: number) => Promise<void> },
  ) {
    if (!Number.isInteger(config.creditsPerMinute) || config.creditsPerMinute <= 0) {
      throw new Error(
        `creditsPerMinute phai la so nguyen > 0, nhan duoc: ${config.creditsPerMinute}`,
      );
    }
    this.capacity = config.creditsPerMinute;
    this.refillPerMs = this.capacity / 60_000;
    this.now = opts?.now ?? Date.now;
    this.sleep = opts?.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.tokens = this.capacity;
    this.lastRefillMs = this.now();
  }

  /** So token hien co (de test + UI chan doan). */
  availableNow(): number {
    this.refill();
    return this.tokens;
  }

  /**
   * Cho toi khi du token cho `credits` roi tru. FIFO theo thu tu goi.
   * credits > capacity thi throw ngay (bucket khong bao gio du).
   */
  acquire(credits: number): Promise<void> {
    if (!Number.isInteger(credits) || credits <= 0) {
      throw new Error(`So credit can lay phai la so nguyen > 0, nhan duoc: ${credits}`);
    }
    if (credits > this.capacity) {
      throw new Error(
        `So credit can lay (${credits}) vuot suc chua bucket (${this.capacity}) — khong bao gio du token`,
      );
    }
    const run = this.tail.then(() => this.waitForTokens(credits));
    // Giu chuoi song ke ca khi run reject (khong lam ket cac acquire sau).
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private refill(): void {
    const nowMs = this.now();
    const elapsed = nowMs - this.lastRefillMs;
    if (elapsed <= 0) return;
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerMs);
    this.lastRefillMs = nowMs;
  }

  private async waitForTokens(credits: number): Promise<void> {
    for (;;) {
      this.refill();
      if (this.tokens >= credits) {
        this.tokens -= credits;
        return;
      }
      const deficit = credits - this.tokens;
      const waitMs = Math.ceil(deficit / this.refillPerMs);
      await this.sleep(waitMs);
    }
  }
}
