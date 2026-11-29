import { timeframeToMs } from "./types.js";

/**
 * Dong bo gio server (doc muc 6, NFR-07: lech <= 1 giay).
 * Khe cam: nhan vao ham lay gio server cua provider; Giai doan 0
 * CHUA goi mang that — provider that se truyen serverTime() cua no.
 */
export class ServerClock {
  private offsetMs = 0;
  private lastSyncAt: number | null = null;

  /** Dong bo 1 lan voi gio server. Tra ve offset (ms) vua tinh. */
  async sync(serverTime: () => Promise<number>): Promise<number> {
    const server = await serverTime();
    if (!Number.isFinite(server)) {
      throw new Error("Gio server khong hop le (khong phai so huu han)");
    }
    this.offsetMs = server - Date.now();
    this.lastSyncAt = Date.now();
    return this.offsetMs;
  }

  /** Dat truc tiep offset (dung cho test / replay voi dong ho gia). */
  setOffset(offsetMs: number): void {
    if (!Number.isFinite(offsetMs)) {
      throw new Error("Offset phai la so huu han");
    }
    this.offsetMs = offsetMs;
    this.lastSyncAt = Date.now();
  }

  get offset(): number {
    return this.offsetMs;
  }

  isSynced(): boolean {
    return this.lastSyncAt !== null;
  }

  /** Gio hien tai theo dong ho server (gio may + offset). */
  now(): number {
    return Date.now() + this.offsetMs;
  }

  /** So ms con lai toi khi nen dong (khong am). */
  timeUntilClose(candleOpenTs: number, timeframe: string): number {
    const closeTs = candleOpenTs + timeframeToMs(timeframe);
    return Math.max(0, closeTs - this.now());
  }

  /** So giay con lai toi khi nen dong, lam tron xuong. */
  secondsUntilClose(candleOpenTs: number, timeframe: string): number {
    return Math.floor(this.timeUntilClose(candleOpenTs, timeframe) / 1000);
  }
}
