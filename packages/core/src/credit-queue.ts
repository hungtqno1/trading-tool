/**
 * Hang doi credit — V11-1b §5.1 (D-29, thiet ke R3).
 *
 * Sliding window: toi da `creditsPerMinute` credit duoc cap trong
 * BAT KY cua so truot 60.000 ms nao (luu moc thoi gian tung lan
 * cap). Ban token-bucket cu refill lien tuc 8/60 token/giay nen
 * burst 8 luc t=0 + 1 token moi 7,5s — trong cua so [0,60s) co
 * the cap toi 15 credit, vuot han 8/phut cua Twelve Data (nguon
 * goc cac dot 429). Sliding window chan dung han: credit cap luc
 * t chi "tra lai" khi t roi khoi cua so (t + 60.000 ms).
 *
 * `acquire(1)` truoc moi request REST cua provider bi gioi han.
 * Dat o tang fetch (khong dat o Hub) vi Hub khong goi HTTP truc
 * tiep — moi call REST di qua fetchJson nen chi tang fetch la diem
 * choke duy nhat (ke ca IngestionService va poll bac).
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
  /** So credit toi da trong moi cua so truot 60s. Phai la so nguyen > 0. */
  creditsPerMinute: number;
}

/** Do dai cua so truot (ms). */
const WINDOW_MS = 60_000;

export class CreditQueue {
  private readonly capacity: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  /** Moc cap credit con trong cua so (tang dan). Moi credit 1 moc. */
  private grants: number[] = [];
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
    this.now = opts?.now ?? Date.now;
    this.sleep = opts?.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** So credit con cap duoc ngay luc nay (de test + UI chan doan). */
  availableNow(): number {
    this.prune(this.now());
    return this.capacity - this.grants.length;
  }

  /**
   * Cho toi khi cua so con cho cho `credits` roi ghi moc cap.
   * FIFO theo thu tu goi. credits > capacity thi throw ngay
   * (cua so khong bao gio du cho).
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
    const run = this.tail.then(() => this.waitForWindow(credits));
    // Giu chuoi song ke ca khi run reject (khong lam ket cac acquire sau).
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /** Bo cac moc da roi khoi cua so (<= now - 60.000 ms). */
  private prune(nowMs: number): void {
    const cutoff = nowMs - WINDOW_MS;
    let drop = 0;
    while (drop < this.grants.length && (this.grants[drop] as number) <= cutoff) {
      drop++;
    }
    if (drop > 0) this.grants.splice(0, drop);
  }

  private async waitForWindow(credits: number): Promise<void> {
    for (;;) {
      const nowMs = this.now();
      this.prune(nowMs);
      if (this.grants.length + credits <= this.capacity) {
        for (let i = 0; i < credits; i++) this.grants.push(nowMs);
        return;
      }
      // Cho den khi du moc cu nhat roi khoi cua so de giai phong
      // cho: can giai phong (grants + credits - capacity) moc,
      // moc thu k (0-based) het han luc grants[k] + 60.000 ms.
      const freeNeeded = this.grants.length + credits - this.capacity;
      const expiry = (this.grants[freeNeeded - 1] as number) + WINDOW_MS;
      await this.sleep(Math.max(1, expiry - nowMs));
    }
  }
}
