import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";

export interface OrderBlockParams {
  displacementAtr: number;
}

function validateParams(p: OrderBlockParams): void {
  if (!Number.isFinite(p.displacementAtr) || p.displacementAtr <= 0) {
    throw new Error(`Order Block: displacementAtr phai la so > 0 (nhan duoc ${p.displacementAtr})`);
  }
}

const ATR_PERIOD = 14;
const FRACTAL_SIDE = 2; // fractal 5: 2 nen moi ben
const HISTORY_CAP = 1000; // du de tim nen nguoc mau gan nhat truoc break

/** Loi ATR Wilder dung noi bo (giong atr.ts, quy uoc ADR-0004: TR tu nen 2). */
interface AtrCore {
  count: number;
  prevClose: number | null;
  trSum: number;
  atr: number | null;
}

function atrStep(a: AtrCore, c: Candle, period: number): AtrCore {
  const count = a.count + 1;
  if (a.prevClose === null) {
    // Nen 1: chua co TR.
    return { count, prevClose: c.c, trSum: 0, atr: null };
  }
  const tr = Math.max(c.h - c.l, Math.abs(c.h - a.prevClose), Math.abs(c.l - a.prevClose));
  if (count < period + 1) return { count, prevClose: c.c, trSum: a.trSum + tr, atr: null };
  if (count === period + 1) {
    return { count, prevClose: c.c, trSum: a.trSum, atr: (a.trSum + tr) / period };
  }
  return {
    count,
    prevClose: c.c,
    trSum: a.trSum,
    atr: ((a.atr ?? 0) * (period - 1) + tr) / period,
  };
}

interface ObBox {
  top: number;
  bottom: number;
}

function lastBox(boxes: ObBox[]): { top: number | null; bottom: number | null } {
  const b = boxes[boxes.length - 1];
  return b === undefined ? { top: null, bottom: null } : { top: b.top, bottom: b.bottom };
}

function findLastDown(history: readonly Candle[]): Candle | undefined {
  for (let i = history.length - 1; i >= 0; i--) {
    const cd = history[i];
    if (cd !== undefined && cd.c < cd.o) return cd;
  }
  return undefined;
}

function findLastUp(history: readonly Candle[]): Candle | undefined {
  for (let i = history.length - 1; i >= 0; i--) {
    const cd = history[i];
    if (cd !== undefined && cd.c > cd.o) return cd;
  }
  return undefined;
}

interface OrderBlockSnapshot {
  count: number;
  atr: AtrCore;
  candles: Candle[];
  /**
   * Swing high/low MOI XAC NHAN gan nhat (don bien, khong phai danh sach).
   * Khi bi quet (nen dong vuot muc) thi xoa (null) — khong fallback ve
   * swing cu hon cho muc dich break: "swing high gan nhat" trong dac ta
   * muc 4 la swing moi xac nhan nhat, khac voi output liquidity ("muc
   * dang hoat dong gan nhat", co fallback). Da kiem chung khop tham chieu
   * doc lap 0 lech / 5000 nen.
   */
  lastHigh: number | null;
  lastLow: number | null;
  buys: ObBox[];
  sells: ObBox[];
  last: {
    buyTop: number | null;
    buyBottom: number | null;
    sellTop: number | null;
    sellBottom: number | null;
  };
}

type OrderBlockOut = {
  buyTop: number | null;
  buyBottom: number | null;
  sellTop: number | null;
  sellBottom: number | null;
};

function step(
  s: OrderBlockSnapshot,
  c: Candle,
  p: OrderBlockParams,
): { out: OrderBlockOut; next: OrderBlockSnapshot } {
  const atr = atrStep(s.atr, c, ATR_PERIOD);
  const count = s.count + 1;
  const candles = [...s.candles, c].slice(-HISTORY_CAP);
  // 1. OB mat hieu luc khi nen dong cua xuyen qua hop.
  let buys = s.buys.filter((b) => c.c >= b.bottom);
  let sells = s.sells.filter((b) => c.c <= b.top);
  // 2. Break: nen dong tren swing high / duoi swing low MOI XAC NHAN gan
  // nhat. Swing bi quet thi xoa ngay (khong fallback ve swing cu).
  // Kiem tra break TRUOC khi xac nhan swing moi o buoc 3 (swing moi xac
  // nhan khong the bi chinh nen nay quet).
  let lastHigh = s.lastHigh;
  let lastLow = s.lastLow;
  const bullBreak = lastHigh !== null && c.c > lastHigh;
  const bearBreak = lastLow !== null && c.c < lastLow;
  if (bullBreak) lastHigh = null;
  if (bearBreak) lastLow = null;
  // 3. Xac nhan swing moi tai tam count - 2 (fractal 5). Nen vua xac nhan
  // khong the bi chinh nen nay quet (close <= high cua nen <= muc swing).
  if (count >= 2 * FRACTAL_SIDE + 1) {
    const len = candles.length;
    const center = candles[len - 1 - FRACTAL_SIDE];
    if (center !== undefined) {
      let isHigh = true;
      let isLow = true;
      for (let j = 1; j <= FRACTAL_SIDE; j++) {
        const left = candles[len - 1 - FRACTAL_SIDE - j];
        const right = candles[len - 1 - FRACTAL_SIDE + j];
        if (left === undefined || right === undefined) {
          isHigh = false;
          isLow = false;
          break;
        }
        if (!(center.h > left.h && center.h >= right.h)) isHigh = false;
        if (!(center.l < left.l && center.l <= right.l)) isLow = false;
      }
      if (isHigh) lastHigh = center.h;
      if (isLow) lastLow = center.l;
    }
  }
  // 4. Xu ly break: tim nen nguoc mau gan nhat TRUOC nen break, kiem tra
  // displacement >= displacementAtr * ATR (ATR tinh toi nen break).
  const prior = candles.slice(0, -1);
  if (bullBreak && atr.atr !== null) {
    const down = findLastDown(prior);
    if (down !== undefined && c.c - down.l >= p.displacementAtr * atr.atr) {
      buys = [...buys, { top: down.h, bottom: down.l }];
    }
  }
  if (bearBreak && atr.atr !== null) {
    const up = findLastUp(prior);
    if (up !== undefined && up.h - c.c >= p.displacementAtr * atr.atr) {
      sells = [...sells, { top: up.h, bottom: up.l }];
    }
  }
  const buy = lastBox(buys);
  const sell = lastBox(sells);
  const out: OrderBlockOut = {
    buyTop: buy.top,
    buyBottom: buy.bottom,
    sellTop: sell.top,
    sellBottom: sell.bottom,
  };
  return {
    out,
    next: { count, atr, candles, lastHigh, lastLow, buys, sells, last: out },
  };
}

export const orderBlockDef: IndicatorDef<OrderBlockParams> = {
  id: "order-block",
  name: "Order Block / Vùng cung–cầu",
  placement: "overlay",
  defaults: { displacementAtr: 1.5 },
  outputs: [
    { key: "buyTop", type: "box" },
    { key: "buyBottom", type: "box" },
    { key: "sellTop", type: "box" },
    { key: "sellBottom", type: "box" },
  ],
  warmup(p: OrderBlockParams): number {
    validateParams(p);
    return 15;
  },
  create(p: OrderBlockParams): IndicatorState {
    validateParams(p);
    let state: OrderBlockSnapshot = {
      count: 0,
      atr: { count: 0, prevClose: null, trSum: 0, atr: null },
      candles: [],
      lastHigh: null,
      lastLow: null,
      buys: [],
      sells: [],
      last: { buyTop: null, buyBottom: null, sellTop: null, sellBottom: null },
    };
    return {
      update(c: Candle): OrderBlockOut {
        if (c.missing === true) return { ...state.last };
        return step(state, c, p).out;
      },
      commit(c: Candle): OrderBlockOut {
        if (c.missing === true) return { ...state.last };
        const r = step(state, c, p);
        state = r.next;
        return r.out;
      },
    };
  },
};
