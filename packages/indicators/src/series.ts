import type { Candle, IndicatorDef } from "@goldpulse/core";

/** 1 diem / nen: gia tri cua moi output key (null = chua du warmup). */
export interface IndicatorSeriesPoint {
  time: number;
  values: Record<string, number | null>;
}

/**
 * Engine tang dan cho 1 chi bao — giu IndicatorState song suot phien ve.
 * advance() chi commit cac nen moi da dong + update() nen dang chay, nen
 * chi phi moi tick la O(1) thay vi tinh lai toan bo chuoi (GD3: dem nguoc +
 * ve lai moi tick; tinh lai toan bo 10 chi bao / 1440 nen do duoc ~72 ms,
 * vuot xa khoang tick demo 50 ms va lam hong NFR-01/NFR-03).
 *
 * Tu phat hien lich su bi thay the (doi khung/ma, patch gap-fill, cat bot)
 * bang checksum tren cac nen da dong da commit: checksum lech -> reset va
 * tra toan bo diem (nguoi goi phai setData lai thay vi update()).
 */
export interface IndicatorEngine {
  advance(candles: readonly Candle[]): {
    /** Diem moi/thay doi tu lan goi truoc, theo thu tu thoi gian. */
    points: IndicatorSeriesPoint[];
    /** Ts cua nen da dong cuoi cung da commit (-Infinity neu chua co). */
    committedThrough: number;
  };
}

export function createIndicatorEngine(
  def: IndicatorDef<Record<string, number | string>>,
  params: Record<string, number | string>,
): IndicatorEngine {
  let state = def.create(params);
  let committedThrough = -Infinity;
  /** Checksum tren cac nen da dong da commit (de phat hien patch/thay lich su). */
  let prefixChecksum = 0;

  /**
   * Hash lăn tren cac nen da dong (V11-4b, hieu nang): int32 overflow
   * (Math.imul + |0) thay cho `% 4294967291` — `%` tren double la
   * runtime call dat, goi 2 lan / advance tren toan bo lich su. Hash
   * chi dung de so sanh bang nhau trong phien (phat hien lich su bi
   * sua) nen dang int32 la du; gia tri cu the khong co y nghia ben
   * ngoai (khong luu tru, khong so sanh xuyen phien).
   */
  function checksumOf(candles: readonly Candle[], throughTs: number): number {
    let h = 0;
    for (const c of candles) {
      if (!c.closed || c.ts > throughTs) continue;
      h = (Math.imul(h, 31) + c.ts + Math.round(c.c * 1e4)) | 0;
    }
    return h;
  }

  function reset(): void {
    state = def.create(params);
    committedThrough = -Infinity;
    prefixChecksum = 0;
  }

  return {
    advance(candles) {
      if (candles.length === 0) return { points: [], committedThrough };
      // Lich su da commit bi sua (patch, doi khung/ma, cat bot) -> reset.
      if (
        committedThrough !== -Infinity &&
        checksumOf(candles, committedThrough) !== prefixChecksum
      ) {
        reset();
      }
      const points: IndicatorSeriesPoint[] = [];
      for (const c of candles) {
        if (c.ts <= committedThrough) continue;
        if (c.closed) {
          points.push({ time: c.ts, values: state.commit(c) });
          committedThrough = c.ts;
        }
      }
      const last = candles[candles.length - 1];
      if (last !== undefined && !last.closed && last.ts > committedThrough) {
        points.push({ time: last.ts, values: state.update(last) });
      }
      prefixChecksum = checksumOf(candles, committedThrough);
      return { points, committedThrough };
    },
  };
}

export function computeIndicatorSeries(
  def: IndicatorDef<Record<string, number | string>>,
  params: Record<string, number | string>,
  candles: readonly Candle[],
): IndicatorSeriesPoint[] {
  const state = def.create(params);
  const out: IndicatorSeriesPoint[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (!c) continue;
    const isLast = i === candles.length - 1;
    const values = isLast && !c.closed ? state.update(c) : state.commit(c);
    out.push({ time: c.ts, values });
  }
  return out;
}
