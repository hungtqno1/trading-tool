import { CandleAggregator, EventBus, timeframeToMs } from "@goldpulse/core";
import type { AlertBusPayload, Candle, Tick } from "@goldpulse/core";
import {
  AlertEngine,
  DEFAULT_SL_ATR,
  DEFAULT_TP_ATR,
  RuleStore,
  suggestSlTp,
} from "@goldpulse/alerts";
import type { AlertRule, AlertSide } from "@goldpulse/alerts";
import { BacktestValuesProvider } from "./values.js";

/**
 * Backtest that — FR-18 / Giai doan 5 (doc muc 3, muc 10, man hinh 6).
 *
 * Chay 1 AlertRule tren nen M1 lich su qua AlertEngine that (khong dung
 * stub, khong mo phong rieng logic rule): mo phong tick-by-tick, KHONG
 * look-ahead — moi tick chi thay du lieu toi thoi diem do (nen da dong +
 * nen dang chay o dang partial; chi bao tinh tang dan, xem values.ts).
 *
 * Quy uoc (chi tiet: docs/adr/0018-gd5-sltp-backtest.md):
 * - Tick mo phong: 4 tick/nen theo thu tu open, high, low, close, trai
 *   deu trong nen (+0/+25%/+50%/+75% do dai nen) — giong
 *   MemoryReplayProvider ohlcTicks. Nho do AlertEngine do duoc do on
 *   dinh >= 3 giay va >= 3 tick de PRE (1 tick/nen thi khong bao gio PRE).
 * - Vao lenh: tai CONFIRM cua rule (gia = gia dong cua nen xac nhan,
 *   entryTs = thoi diem dong nen). Chi 1 vi the mo tai 1 thoi diem
 *   (khong them lenh khi da co vi the); CONFIRM trong luc co vi the van
 *   dem vao confirmedCount.
 * - SL/TP: lay tu ATR(14) tai thoi diem vao lenh (rule.riskHint ?? mac
 *   dinh SL 1,5xATR / TP 3xATR — dung chung suggestSlTp cua FR-17).
 *   Kiem tra tren tung tick sau khi vao: cham SL truoc -> thoat o muc SL,
 *   cham TP -> thoat o muc TP (thu tu tick O/H/L/C quyet dinh cham nao
 *   truoc trong cung 1 nen). Chua du warmup ATR(14) luc vao -> khong co
 *   SL/TP, vi the chi thoat o cuoi khoang chay.
 * - Thoat o cuoi khoang chay (exitReason "END") theo gia dong nen cuoi.
 * - Gate thi truong (tam dung / thieu du lieu / dong cua cuoi tuan) cua
 *   AlertEngine live KHONG ap dung o day: backtest chay tren nen lich su
 *   da co san; nen missing van bi loai truoc khi chay.
 * - Khung cua rule != M1: gop nen M1 thanh khung do (CandleAggregator).
 * - Chua co phi / truot gia; PnL tinh theo 1 don vi, don vi gia.
 *
 * v1.0 chi phan tich + canh bao, KHONG dat lenh that. Ket qua backtest la
 * mo phong tren du lieu lich su — moi hien thi kem dong
 * "Khong phai khuyen nghi dau tu."
 */

export interface BacktestConfig {
  rule: AlertRule;
  from: number; // epoch ms
  to: number; // epoch ms
  /**
   * Nen M1 lich su trong [from, to] (lay tu
   * MemoryReplayProvider.history() / ReplayProvider.history() — doc
   * muc 10: test canh bao bat buoc dung replay; runner khong doc file
   * truc tiep de chay duoc ca trong browser).
   */
  candles: Candle[];
  /** Ghi de he so SL (mac dinh: rule.riskHint.slAtr ?? 1,5). */
  slAtr?: number;
  /** Ghi de he so TP (mac dinh: rule.riskHint.tpAtr ?? 3,0). */
  tpAtr?: number;
}

export type BacktestExitReason = "SL" | "TP" | "END";

export interface BacktestTrade {
  entryTs: number;
  exitTs: number;
  entryPrice: number;
  exitPrice: number;
  pnl: number;
  /** Huong cua rule (BUY = mua len, SELL = ban xuong). */
  side?: AlertSide;
  /** Ly do thoat: cham SL / cham TP / het khoang chay. */
  exitReason?: BacktestExitReason;
  /** Muc SL dung cho lenh nay (undefined neu luc vao chua co ATR). */
  stopLoss?: number;
  /** Muc TP dung cho lenh nay (undefined neu luc vao chua co ATR). */
  takeProfit?: number;
}

export interface BacktestResult {
  trades: BacktestTrade[];
  totalTrades: number;
  winRate: number; // 0..1
  profitFactor: number;
  maxDrawdown: number;
  /** So su kien PRE / CONFIRMED / CANCELLED cua AlertEngine trong dot chay. */
  preCount: number;
  confirmedCount: number;
  cancelledCount: number;
}

export function emptyResult(): BacktestResult {
  return {
    trades: [],
    totalTrades: 0,
    winRate: 0,
    profitFactor: 0,
    maxDrawdown: 0,
    preCount: 0,
    confirmedCount: 0,
    cancelledCount: 0,
  };
}

/**
 * Runner that: 1 class `BacktestRunner` (khong tach interface rieng —
 * ESLint cam gop ten interface + class; class van dung duoc o vi tri
 * kieu nho structural typing).
 */

/**
 * Tinh cac chi so tu danh sach trade da dong (thuan, de test doc lap):
 * - winRate = so trade lai / tong trade (0 khi khong co trade).
 * - profitFactor = tong lai / tong lo; = 0 khi khong co trade;
 *   = Infinity khi co lai ma khong co trade lo nao.
 * - maxDrawdown = muc giam lon nhat tu dinh xuong day cua duong von
 *   cong don theo gia dong (don vi gia, >= 0).
 */
export function computeMetrics(trades: readonly BacktestTrade[]): {
  totalTrades: number;
  winRate: number;
  profitFactor: number;
  maxDrawdown: number;
} {
  const totalTrades = trades.length;
  if (totalTrades === 0) {
    return { totalTrades: 0, winRate: 0, profitFactor: 0, maxDrawdown: 0 };
  }
  let wins = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;
  for (const t of trades) {
    if (t.pnl > 0) {
      wins += 1;
      grossProfit += t.pnl;
    } else if (t.pnl < 0) {
      grossLoss += -t.pnl;
    }
    equity += t.pnl;
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDrawdown) maxDrawdown = dd;
  }
  const profitFactor =
    grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Number.POSITIVE_INFINITY : 0;
  return { totalTrades, winRate: wins / totalTrades, profitFactor, maxDrawdown };
}

interface OpenPosition {
  entryTs: number;
  entryPrice: number;
  stopLoss: number | undefined;
  takeProfit: number | undefined;
}

function reqPositiveFinite(value: number | undefined, fallback: number, name: string): number {
  const v = value ?? fallback;
  if (!Number.isFinite(v) || v <= 0) {
    throw new RangeError(`[backtest] ${name} phai la so huu han > 0 (nhan duoc ${v})`);
  }
  return v;
}

export class BacktestRunner {
  async run(config: BacktestConfig): Promise<BacktestResult> {
    return executeBacktest(config);
  }
}

/** Nhan chay dong bo (run() chi boc Promise theo interface cu). */
export function executeBacktest(config: BacktestConfig): BacktestResult {
  const { rule } = config;
  const slAtr = reqPositiveFinite(config.slAtr, rule.riskHint?.slAtr ?? DEFAULT_SL_ATR, "slAtr");
  const tpAtr = reqPositiveFinite(config.tpAtr, rule.riskHint?.tpAtr ?? DEFAULT_TP_ATR, "tpAtr");
  let tfMin: number;
  try {
    tfMin = timeframeToMs(rule.timeframe) / 60_000;
  } catch {
    throw new Error(`[backtest] Khung thoi gian khong ho tro: ${rule.timeframe}`);
  }
  if (!Number.isInteger(tfMin) || tfMin < 1) {
    throw new Error(`[backtest] Khung thoi gian khong ho tro: ${rule.timeframe}`);
  }

  // Nen trong [from, to], sap theo thoi gian; loai nen missing (khong co
  // gia that) — giong gate cua AlertEngine live (nen missing thi reset lang).
  const m1 = [...config.candles]
    .filter((c) => c.ts >= config.from && c.ts <= config.to)
    .filter((c) => !(c.missing === true && c.gapFilled !== true))
    .sort((a, b) => a.ts - b.ts);
  if (m1.length === 0 || rule.enabled === false) return emptyResult();

  const bars =
    tfMin === 1 ? m1.map((c) => ({ ...c, closed: true })) : CandleAggregator.aggregate(m1, tfMin);
  if (bars.length === 0) return emptyResult();
  const barMs = tfMin * 60_000;

  const bus = new EventBus();
  const values = new BacktestValuesProvider(rule);
  // V11-4a (D-22): dong ho wall-clock cua engine phai theo gio mo phong
  // cua backtest (tick lich su). De Date.now mac dinh thi moi tick lich
  // su deu bi coi la stale (tuoi ~ngay) va khong bao gio co PRE — hoi quy
  // ve 0 giao dich. Chi noi dong ho, khong doi hanh vi backtest.
  let lastTickTs = bars[0]?.ts ?? 0;
  const engine = new AlertEngine({
    rules: new RuleStore([rule]),
    bus,
    values,
    // Gate mo phong: chay tren nen lich su da co san, khong ap gate
    // tam dung / dong cua cuoi tuan cua live (xem ADR-0018).
    gate: {
      isReliable: () => true,
      paused: () => false,
      hasRealData: () => true,
    },
    now: () => lastTickTs,
  });

  const trades: BacktestTrade[] = [];
  let preCount = 0;
  let confirmedCount = 0;
  let cancelledCount = 0;
  // Vi the dang mo (holder object thay vi `let`: bien `let` bi gan
  // trong closure checkExit/handler bus nen TS thu hep kieu ve never
  // o khoi thoat cuoi khoang — xem ghi chu o khoi do).
  const position: { current: OpenPosition | null } = { current: null };

  const checkExit = (tickTs: number, price: number): void => {
    const current = position.current;
    if (current === null) return;
    const { stopLoss, takeProfit } = current;
    let exitPrice: number | null = null;
    let reason: BacktestExitReason | null = null;
    if (rule.side === "BUY") {
      if (stopLoss !== undefined && price <= stopLoss) {
        exitPrice = stopLoss;
        reason = "SL";
      } else if (takeProfit !== undefined && price >= takeProfit) {
        exitPrice = takeProfit;
        reason = "TP";
      }
    } else {
      if (stopLoss !== undefined && price >= stopLoss) {
        exitPrice = stopLoss;
        reason = "SL";
      } else if (takeProfit !== undefined && price <= takeProfit) {
        exitPrice = takeProfit;
        reason = "TP";
      }
    }
    if (exitPrice === null || reason === null) return;
    const pnl =
      rule.side === "BUY" ? exitPrice - current.entryPrice : current.entryPrice - exitPrice;
    trades.push({
      entryTs: current.entryTs,
      exitTs: tickTs,
      entryPrice: current.entryPrice,
      exitPrice,
      pnl,
      side: rule.side,
      exitReason: reason,
      stopLoss: current.stopLoss,
      takeProfit: current.takeProfit,
    });
    position.current = null;
  };

  bus.on("alert:pre", () => {
    preCount += 1;
  });
  bus.on("alert:cancel", () => {
    cancelledCount += 1;
  });
  bus.on("alert:confirm", (p: AlertBusPayload) => {
    confirmedCount += 1;
    if (position.current !== null) return; // Da co vi the — khong them lenh.
    const suggestion = suggestSlTp(p.price, rule.side, values.getSnapshot().atr, {
      slAtr,
      tpAtr,
    });
    position.current = {
      entryTs: p.barTs + barMs,
      entryPrice: p.price,
      stopLoss: suggestion?.stopLoss,
      takeProfit: suggestion?.takeProfit,
    };
  });

  engine.start();
  try {
    const closed: Candle[] = [];
    for (const bar of bars) {
      // 4 tick/nen O/H/L/C, trai deu trong nen (giong ohlcTicks cua
      // MemoryReplayProvider): du tick + du giay de engine PRE duoc.
      const prices = [bar.o, bar.h, bar.l, bar.c];
      let h = bar.o;
      let l = bar.o;
      for (let k = 0; k < 4; k++) {
        const price = prices[k] as number;
        h = Math.max(h, price);
        l = Math.min(l, price);
        const tickTs = bar.ts + (k * barMs) / 4;
        lastTickTs = tickTs;
        const tick: Tick = {
          symbol: rule.symbol,
          ts: tickTs,
          last: price,
          bid: price,
          volume: k === 3 ? bar.v : 0,
        };
        const partial: Candle = {
          ts: bar.ts,
          o: bar.o,
          h,
          l,
          c: price,
          v: tick.volume ?? 0,
          closed: false,
        };
        engine.onTick(tick);
        values.refresh([...closed, partial], price);
        engine.onCandleUpdate(partial);
        checkExit(tickTs, price);
      }
      const closedBar: Candle = { ...bar, closed: true };
      values.refresh([...closed, closedBar], bar.c);
      engine.onCandleClose(closedBar);
      closed.push(closedBar);
    }
  } finally {
    engine.stop();
  }

  // Vi the con mo o cuoi khoang: thoat theo gia dong nen cuoi.
  const remaining = position.current;
  const lastBar = bars[bars.length - 1] as Candle;
  if (remaining !== null) {
    const exitPrice = lastBar.c;
    const pnl =
      rule.side === "BUY" ? exitPrice - remaining.entryPrice : remaining.entryPrice - exitPrice;
    trades.push({
      entryTs: remaining.entryTs,
      exitTs: lastBar.ts + barMs,
      entryPrice: remaining.entryPrice,
      exitPrice,
      pnl,
      side: rule.side,
      exitReason: "END",
      stopLoss: remaining.stopLoss,
      takeProfit: remaining.takeProfit,
    });
    position.current = null;
  }

  const metrics = computeMetrics(trades);
  return { trades, ...metrics, preCount, confirmedCount, cancelledCount };
}
