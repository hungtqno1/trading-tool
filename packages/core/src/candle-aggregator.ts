import type { Candle } from "./types.js";

/**
 * Gop nen M1 thanh khung N phut (doc muc 6, FR-05, TC-01).
 * Nen M1 la du lieu goc duy nhat; moc mo nen tinh theo UTC tu 00:00,
 * tuc la bucket = floor(ts / (N phut)) — khop voi moc UTC 00:00 vi
 * epoch 00:00:00 UTC 01/01/1970 la boi so cua moi khoang N phut.
 */
export class CandleAggregator {
  private current: Candle | null = null;
  private currentBucket = -1;

  constructor(private readonly minutes: number) {
    if (!Number.isInteger(minutes) || minutes < 1) {
      throw new Error(`So phut gop nen phai la so nguyen >= 1, nhan duoc: ${minutes}`);
    }
  }

  get timeframeMinutes(): number {
    return this.minutes;
  }

  static bucketStart(ts: number, minutes: number): number {
    const ms = minutes * 60_000;
    return Math.floor(ts / ms) * ms;
  }

  /**
   * Gop mot mang nen M1 da dong thanh nen N phut.
   * Nen tra ve co closed = true (gia dinh dau vao la nen M1 da dong).
   */
  static aggregate(candles: readonly Candle[], minutes: number): Candle[] {
    if (!Number.isInteger(minutes) || minutes < 1) {
      throw new Error(`So phut gop nen phai la so nguyen >= 1, nhan duoc: ${minutes}`);
    }
    const out: Candle[] = [];
    let cur: Candle | null = null;
    let bucket = -1;
    for (const c of candles) {
      const b = CandleAggregator.bucketStart(c.ts, minutes);
      if (cur === null || b !== bucket) {
        if (cur !== null) out.push(cur);
        bucket = b;
        cur = { ts: b, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v, closed: true };
        // V11-1: giu nhan volumeKind cua nen dau tien trong bucket
        // (moi nen trong bucket cung provider nen cung loai volume).
        if (c.volumeKind !== undefined) cur.volumeKind = c.volumeKind;
      } else {
        cur.h = Math.max(cur.h, c.h);
        cur.l = Math.min(cur.l, c.l);
        cur.c = c.c;
        cur.v += c.v;
      }
    }
    if (cur !== null) out.push(cur);
    return out;
  }

  /**
   * Nap tung nen M1 (da dong hoac dang chay). Tra ve nen N phut vua
   * dong khi chuyen sang bucket moi; tra ve null neu van trong cung bucket.
   * Nen dang chay co closed = false; nen tra ve co closed = true.
   */
  add(c: Candle): Candle | null {
    const bucket = CandleAggregator.bucketStart(c.ts, this.minutes);
    if (this.current === null || bucket !== this.currentBucket) {
      const done = this.current;
      if (done !== null) done.closed = true;
      this.currentBucket = bucket;
      this.current = { ts: bucket, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v, closed: false };
      // V11-1: giu nhan volumeKind cua nen M1 vao bucket.
      if (c.volumeKind !== undefined) this.current.volumeKind = c.volumeKind;
      return done;
    }
    this.current.h = Math.max(this.current.h, c.h);
    this.current.l = Math.min(this.current.l, c.l);
    this.current.c = c.c;
    this.current.v += c.v;
    return null;
  }

  /** Nen N phut dang chay (chua dong), hoac null neu chua co du lieu. */
  currentCandle(): Candle | null {
    return this.current === null ? null : { ...this.current };
  }

  /** Dong buoc nen dang chay (vd. khi ket thuc phien replay). */
  flush(): Candle | null {
    const done = this.current;
    if (done !== null) done.closed = true;
    this.current = null;
    this.currentBucket = -1;
    return done;
  }
}
