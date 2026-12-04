import {
  CandleAggregator,
  DEFAULT_COST_MODEL,
  EventBus,
  applyEntryCost,
  applyExitCost,
  timeframeToMs,
} from "@goldpulse/core";
import type { AlertBusPayload, Candle, CostModel, Tick } from "@goldpulse/core";
import {
  AlertEngine,
  DEFAULT_SL_ATR,
  DEFAULT_TP_ATR,
  RuleStore,
  suggestSlTp,
} from "@goldpulse/alerts";
import type { AlertRule, AlertSide } from "@goldpulse/alerts";
import { BacktestValuesProvider } from "./values.js";
import { computeK1Metrics } from "./metrics.js";
import { FILL_MODEL_VERSION, configFingerprint, dataFingerprint } from "./fingerprint.js";
import { buildAssumptionLines } from "./report-store.js";
import { DEFAULT_SPLIT_RATIOS, type SplitRatios } from "./splits.js";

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
 * - Vao lenh: tai CONFIRM cua rule, khop tai gia MO cua nen SAU nen xac
 *   nhan (TC-21, D-3 — thay doi co chu y so voi v1.0: khong khop nguoc
 *   tai gia dong nen xac nhan, vi gia do chi biet duoc sau khi nen da
 *   dong). entryTs = thoi diem mo nen sau. Khong co nen sau (tin hieu o
 *   nen cuoi cung cua khoang chay) -> khong mo lenh, khong bia gia khop;
 *   CONFIRM van dem vao confirmedCount, dem rieng vao unfilledCount.
 *   Chi 1 vi the mo tai 1 thoi diem (khong them lenh khi da co vi the);
 *   CONFIRM trong luc co vi the van dem vao confirmedCount.
 * - SL/TP: lay tu ATR(14) tai thoi diem vao lenh (rule.riskHint ?? mac
 *   dinh SL 1,5xATR / TP 3xATR — dung chung suggestSlTp cua FR-17).
 *   Thoat danh gia THEO NEN (TC-22, D-3): sau khi xu ly xong 4 tick mo
 *   phong cua 1 nen, lay H/L that cua nen da dong — BUY: low <= SL va
 *   high >= TP trong cung 1 nen -> thoat o SL, ambiguous = true (khong
 *   chon ket qua co loi); chi cham SL -> thoat SL; chi cham TP -> thoat
 *   TP. SELL doi xung. exitPrice = muc SL/TP (da ap chi phi §1.2),
 *   exitTs = gio dong nen. Chua du warmup ATR(14) luc vao -> khong co
 *   SL/TP, vi the chi thoat o cuoi khoang chay.
 * - Thoat o cuoi khoang chay (exitReason "END") theo gia dong nen cuoi
 *   (da ap chi phi §1.2).
 * - Chi phi (§1.2): gia vao/ra da ap slippage + spread/2 qua CostModel
 *   (mac dinh spread null / slippage 0 / fee 0 — gia khong doi so voi
 *   v1.0 khi dung mac dinh). PnL van tinh theo 1 don vi, don vi gia
 *   (nhu v1.0); PnL tien + fee theo CostModel thuoc runner quyet dinh
 *   (§3) va paper (§8.1) o buoc sau — xem ADR-0053.
 * - Gate thi truong (tam dung / thieu du lieu / dong cua cuoi tuan) cua
 *   AlertEngine live KHONG ap dung o day: backtest chay tren nen lich su
 *   da co san; nen missing van bi loai truoc khi chay.
 * - Khung cua rule != M1: gop nen M1 thanh khung do (CandleAggregator).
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
  /**
   * Cost model ap cho gia vao/ra (§1.2). Mac dinh DEFAULT_COST_MODEL
   * (spread null / slippage 0 / fee 0) — gia khong doi so voi v1.0.
   */
  costModel?: CostModel;
  /**
   * Ti le chia 3 doan train/validation/OOS (L-02 QC PR2: ghi ti le
   * chia vao fingerprint/bao cao — mac dinh 60/20/20, O-V11-5-2).
   * Panel truyen ti le nguoi dung chon; runner ghi vao fingerprint
   * + bao cao + CSV.
   */
  splitRatios?: SplitRatios;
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
  /**
   * true khi 1 nen cham ca SL lan TP (TC-22): thoat o SL (gia dinh bat
   * loi nhat) vi khong co tick that de biet thu tu trong nen. Lenh
   * ambiguous van tinh vao win rate/PF (da thoat o SL nen la lenh thua)
   * nhung duoc gan co de nguoi doc tach rieng khi can.
   */
  ambiguous: boolean;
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
  /** So lenh cham ca SL lan TP trong 1 nen (TC-22, ambiguous = true). */
  ambiguousCount: number;
  /** So CONFIRM khong mo duoc lenh vi khong co nen sau (TC-21 §2.1). */
  unfilledCount: number;
  /** Cost model da ap cho dot chay nay (de bao cao/CSV hien thi §1.3). */
  costModel: CostModel;
  /** Version mo hinh khop lenh (§6: "v11.5.0" moi / "v1.0" cu). */
  fillModelVersion: string;
  /** Fingerprint du lieu (TC-23) — null khi khong co nen de tinh. */
  dataFingerprint: string | null;
  /** Fingerprint config (rule + cost + split + fill — TC-23). */
  configFingerprint: string | null;
  /** Ti le chia 3 doan da dung (L-02 QC PR2) — null khi chua chay. */
  splitRatios: SplitRatios | null;
  /** Dong gia dinh hien tren bao cao + CSV (L-01 QC PR1). */
  assumptionLines: string[];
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
    ambiguousCount: 0,
    unfilledCount: 0,
    costModel: DEFAULT_COST_MODEL,
    fillModelVersion: FILL_MODEL_VERSION,
    dataFingerprint: null,
    configFingerprint: null,
    splitRatios: null,
    assumptionLines: buildAssumptionLines(DEFAULT_COST_MODEL),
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
 *
 * Uy thac cho computeK1Metrics (metrics.ts) de 1 nguon su that duy
 * nhat cho PF/MDD/winRate; hanh vi giong het ban cu — runner.test.ts
 * pin cac gia tri nay.
 */
export function computeMetrics(trades: readonly BacktestTrade[]): {
  totalTrades: number;
  winRate: number;
  profitFactor: number;
  maxDrawdown: number;
} {
  const k1 = computeK1Metrics(
    trades.map((t) => ({
      entryTs: t.entryTs,
      exitTs: t.exitTs,
      pnl: t.pnl,
      pnlMoney: null,
      pnlR: null,
      ambiguous: t.ambiguous,
    })),
  );
  return {
    totalTrades: k1.totalTrades,
    winRate: k1.winRate,
    profitFactor: k1.profitFactor,
    maxDrawdown: k1.maxDrawdown,
  };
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

/**
 * Thoat theo NEN (TC-22, §2.2) — ham thuan, dung chung cho runner cu
 * (AlertEngine) va decision runner (§3): lay H/L that cua nen da dong,
 * khong dung thu tu tick mo phong de quyet dinh cham nao truoc.
 * - BUY: low <= SL va high >= TP trong cung 1 nen -> thoat o SL,
 *   ambiguous = true (khong chon ket qua co loi). Chi cham SL -> SL.
 *   Chi cham TP -> TP. SELL doi xung.
 * - exitPrice = muc SL/TP (da ap chi phi §1.2 qua applyExitCost).
 * - Tra null khi nen khong cham SL/TP nao (khong thoat).
 */
export function exitAtCandleClose(
  bar: Candle,
  side: AlertSide,
  stopLoss: number | undefined,
  takeProfit: number | undefined,
  costModel: CostModel,
): { exitPrice: number; reason: Exclude<BacktestExitReason, "END">; ambiguous: boolean } | null {
  let exitPrice: number | null = null;
  let reason: Exclude<BacktestExitReason, "END"> | null = null;
  let ambiguous = false;
  if (side === "BUY") {
    const hitSl = stopLoss !== undefined && bar.l <= stopLoss;
    const hitTp = takeProfit !== undefined && bar.h >= takeProfit;
    if (hitSl && hitTp) {
      exitPrice = applyExitCost("BUY", stopLoss, costModel);
      reason = "SL";
      ambiguous = true;
    } else if (hitSl) {
      exitPrice = applyExitCost("BUY", stopLoss, costModel);
      reason = "SL";
    } else if (hitTp) {
      exitPrice = applyExitCost("BUY", takeProfit, costModel);
      reason = "TP";
    }
  } else {
    const hitSl = stopLoss !== undefined && bar.h >= stopLoss;
    const hitTp = takeProfit !== undefined && bar.l <= takeProfit;
    if (hitSl && hitTp) {
      exitPrice = applyExitCost("SELL", stopLoss, costModel);
      reason = "SL";
      ambiguous = true;
    } else if (hitSl) {
      exitPrice = applyExitCost("SELL", stopLoss, costModel);
      reason = "SL";
    } else if (hitTp) {
      exitPrice = applyExitCost("SELL", takeProfit, costModel);
      reason = "TP";
    }
  }
  if (exitPrice === null || reason === null) return null;
  return { exitPrice, reason, ambiguous };
}

/** Nhan chay dong bo (run() chi boc Promise theo interface cu). */
export function executeBacktest(config: BacktestConfig): BacktestResult {
  const { rule } = config;
  const costModel = config.costModel ?? DEFAULT_COST_MODEL;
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

  // L-02 QC PR2: fingerprint + ti le chia ghi vao bao cao (giong
  // decision runner §6 — cung du lieu + cung config -> cung fingerprint).
  const splitRatios = config.splitRatios ?? DEFAULT_SPLIT_RATIOS;
  const dataFp = dataFingerprint(m1, { symbol: rule.symbol, timeframe: rule.timeframe });
  // sortedStringify throw khi gap undefined — chi dua field da dinh
  // nghia cua rule vao fingerprint (optional field chi them khi co gia tri).
  const configFp = configFingerprint({
    rule: {
      id: rule.id,
      name: rule.name,
      symbol: rule.symbol,
      timeframe: rule.timeframe,
      side: rule.side,
      leadTimeSec: rule.leadTimeSec,
      stabilitySec: rule.stabilitySec,
      logic: rule.logic,
      conditions: rule.conditions,
      channels: rule.channels,
      cooldownBars: rule.cooldownBars,
      ...(rule.preMode !== undefined ? { preMode: rule.preMode } : {}),
      ...(rule.minReactionSec !== undefined ? { minReactionSec: rule.minReactionSec } : {}),
      ...(rule.proximity !== undefined ? { proximity: rule.proximity } : {}),
      ...(rule.projected !== undefined ? { projected: rule.projected } : {}),
      ...(rule.riskHint !== undefined ? { riskHint: rule.riskHint } : {}),
    },
    slAtr,
    tpAtr,
    costModel,
    splitRatios,
    fillModelVersion: FILL_MODEL_VERSION,
  });
  const assumptionLines = [
    ...buildAssumptionLines(costModel),
    `Chia 3 đoạn: train ${Math.round(splitRatios.train * 100)}% / validation ${Math.round(splitRatios.validation * 100)}% / OOS ${Math.round(splitRatios.oos * 100)}%.`,
    `Mô hình khớp lệnh ${FILL_MODEL_VERSION} (vào lệnh tại giá mở nến sau, thoát theo nến, SL trước khi chạm cả SL+TP).`,
    "Không phải khuyến nghị đầu tư.",
  ];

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
  let unfilledCount = 0;
  // Vi the dang mo (holder object thay vi `let`: bien `let` bi gan
  // trong closure checkExit/handler bus nen TS thu hep kieu ve never
  // o khoi thoat cuoi khoang — xem ghi chu o khoi do).
  const position: { current: OpenPosition | null } = { current: null };

  /**
   * Thoat theo NEN (TC-22, §2.2): chay SAU khi xu ly xong 4 tick mo
   * phong cua 1 nen, TRUOC onCandleClose cua nen do. Lay H/L that cua
   * nen da dong — khong dung thu tu tick mo phong (O/H/L/C) de quyet
   * dinh cham nao truoc, vi khong co tick that trong nen.
   * - BUY: low <= SL va high >= TP trong cung 1 nen -> thoat o SL,
   *   ambiguous = true. Chi cham SL -> SL (false). Chi cham TP -> TP.
   * - SELL doi xung. exitPrice = muc SL/TP (da ap chi phi §1.2),
   *   exitTs = gio dong nen.
   * Chay truoc onCandleClose de vi the vua mo o dong nen nay (vao o gia
   * mo nen sau — TC-21) khong bi danh gia tren nen hien tai, va de
   * CONFIRM o dong nen nay mo duoc lenh moi ngay sau khi vi the cu
   * thoat o cung nen do.
   */
  const checkExitAtCandleClose = (bar: Candle): void => {
    const current = position.current;
    if (current === null) return;
    const { stopLoss, takeProfit } = current;
    const exit = exitAtCandleClose(bar, rule.side, stopLoss, takeProfit, costModel);
    if (exit === null) return;
    const { exitPrice, reason, ambiguous } = exit;
    const pnl =
      rule.side === "BUY" ? exitPrice - current.entryPrice : current.entryPrice - exitPrice;
    trades.push({
      entryTs: current.entryTs,
      exitTs: bar.ts + barMs,
      entryPrice: current.entryPrice,
      exitPrice,
      pnl,
      side: rule.side,
      exitReason: reason,
      stopLoss: current.stopLoss,
      takeProfit: current.takeProfit,
      ambiguous,
    });
    position.current = null;
  };

  // Chi so nen theo ts de tim nen sau nen xac nhan (TC-21): confirm chi
  // biet barTs, khong biet minh dang o vong lap nao.
  const barIndexByTs = new Map<number, number>(bars.map((b, i) => [b.ts, i] as const));

  bus.on("alert:pre", () => {
    preCount += 1;
  });
  bus.on("alert:cancel", () => {
    cancelledCount += 1;
  });
  bus.on("alert:confirm", (p: AlertBusPayload) => {
    confirmedCount += 1;
    if (position.current !== null) return; // Da co vi the — khong them lenh.
    // TC-21 (§2.1): khop tai gia MO cua nen SAU nen xac nhan — gia kha
    // dung som nhat sau tin hieu. Khong co nen sau (tin hieu o nen cuoi
    // cung cua khoang chay) -> khong mo lenh, khong bia gia khop.
    // L-02 QC PR1 (siet): barTs khong co trong map la bat thuong (engine
    // chi confirm tren nen no da xu ly) — dem unfilled thay vi lang lang
    // dung bars[0] lam nen sau.
    const idx = barIndexByTs.get(p.barTs);
    if (idx === undefined) {
      unfilledCount += 1;
      return;
    }
    const nextBar = bars[idx + 1];
    if (nextBar === undefined) {
      unfilledCount += 1;
      return;
    }
    const suggestion = suggestSlTp(p.price, rule.side, values.getSnapshot().atr, {
      slAtr,
      tpAtr,
    });
    position.current = {
      entryTs: nextBar.ts,
      entryPrice: applyEntryCost(rule.side, nextBar.o, costModel),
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
      }
      // TC-22: danh gia thoat theo H/L cua nen vua dong, TRUOC
      // onCandleClose (xem ghi chu o checkExitAtCandleClose).
      checkExitAtCandleClose(bar);
      const closedBar: Candle = { ...bar, closed: true };
      values.refresh([...closed, closedBar], bar.c);
      engine.onCandleClose(closedBar);
      closed.push(closedBar);
    }
  } finally {
    engine.stop();
  }

  // Vi the con mo o cuoi khoang: thoat theo gia dong nen cuoi (da ap
  // chi phi §1.2, exitReason "END" — giu hanh vi v1.0).
  const remaining = position.current;
  const lastBar = bars[bars.length - 1] as Candle;
  if (remaining !== null) {
    const exitPrice = applyExitCost(rule.side, lastBar.c, costModel);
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
      ambiguous: false,
    });
    position.current = null;
  }

  const metrics = computeMetrics(trades);
  return {
    trades,
    ...metrics,
    preCount,
    confirmedCount,
    cancelledCount,
    ambiguousCount: trades.filter((t) => t.ambiguous).length,
    unfilledCount,
    costModel,
    fillModelVersion: FILL_MODEL_VERSION,
    dataFingerprint: dataFp,
    configFingerprint: configFp,
    splitRatios,
    assumptionLines,
  };
}
