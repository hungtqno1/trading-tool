/**
 * Adapter wiring that cho DecisionBacktestRunner — V11-5 §3.2/§3.3.
 *
 * packages/backtest chi biet hop dong (ScoreFn / DecisionEvaluator,
 * xem packages/backtest/src/scoring.ts); implementation that cua
 * ScoreCalculator + DecisionService + Gate + Trade Plan nam o
 * packages/decision va CHUNG 1 ban duy nhat voi driver realtime
 * (engine.ts runDecision) — day la dieu kien tien quyet cho TC-36 (PR5).
 *
 * Adapter nay mirror CHINH XAC buoc tinh cua engine.ts runDecision:
 * - ScoreFn: calculateScores truyen thang (input mirror = ScoreInput).
 * - leadingSide tu diem da cap TC-38 (capped.buy >= capped.sell).
 * - MTF conflict qua analyzeMtf tren cung MtfRow.
 * - invalidation / nearestTarget tu cung helper nearest* + cung
 *   pivotLevels [r1, r2, s1, s2] + cung swing high/low 5 nen.
 * - Null HTF regime map sang UNCERTAIN (giong engine.ts — tu vung
 *   regime tu co gia tri "khong biet"; analyzeMtf map ve F=0).
 * - DecisionService.run() voi isCandleClose=true, timeToCloseMs=0,
 *   nowMs = candleCloseTs (dong ho xac dinh cua backtest, khong
 *   Date.now), marketOpen=true, providerDown=false, timeSyncOk=true,
 *   dataStale=false, gapUnpatched=false, risk=null, riskEnforce=false
 *   (Gate 7 rui ro khong ap trong backtest — xem ADR-0053 muc PR3).
 *
 * LUU Y (§3.5): backtest chi goi evaluator 1 lan / nen dong — PRE
 * khong bao gio duoc phat o day (DecisionService cung xoa candidate o
 * moi lan dong nen, giong realtime). Ket qua moi nen la trang thai
 * CUOI nen (CONFIRM/CANCEL/WAIT).
 */

import {
  DecisionService,
  applyRegimeCap,
  calculateScores,
  nearestResistanceLevelAbove,
  nearestResistanceTop,
  nearestSupportBottom,
  nearestSupportLevelBelow,
} from "@goldpulse/decision";
import type { TradePlan } from "@goldpulse/decision";
import { analyzeMtf, mtfRowFor } from "@goldpulse/mtf";
import type {
  DecisionConfig,
  DecisionEvalInput,
  DecisionEvalOutput,
  DecisionScoreInput,
  DecisionScoreOutput,
  DecisionTradePlan,
  ReplayEvaluator,
  ReplayTickInput,
  ScoreFn,
} from "@goldpulse/backtest";

/** Cac truong cua DecisionRunInput thay doi giua tick va dong nen. */
interface RunEvalOpts {
  isCandleClose: boolean;
  nowMs: number;
  timeToCloseMs: number;
  price: number;
}

/**
 * Chay DecisionService that 1 lan (tick hoac dong nen) — logic chung
 * cua RealDecisionEvaluator (chi dong nen) va RealReplayEvaluator
 * (tick + dong nen). Moi truong khac (marketOpen/providerDown/
 * timeSyncOk/dataStale/gapUnpatched/risk/spread/spec/equity/riskPct)
 * giong het engine.ts runDecision — 2 phia TC-36 chi khac nhau o
 * isCandleClose/nowMs/timeToCloseMs/price.
 */
function runRealDecisionEval(
  service: DecisionService,
  input: DecisionEvalInput,
  opts: RunEvalOpts,
): DecisionEvalOutput {
  const { scores } = input;
  const capped = applyRegimeCap(scores.buyScore, scores.sellScore, input.entryRegime);
  const leadingSide = capped.buy >= capped.sell ? "BUY" : "SELL";
  const row = mtfRowFor(input.timeframeMinutes);
  const mtf = analyzeMtf(row, input.setupRegime, input.trendRegime, leadingSide);
  const pivotLevels =
    input.pivot !== null ? [input.pivot.r1, input.pivot.r2, input.pivot.s1, input.pivot.s2] : [];
  const invalidation =
    leadingSide === "BUY"
      ? nearestSupportBottom(opts.price, input.zonesBuy, pivotLevels, input.swingLow)
      : nearestResistanceTop(opts.price, input.zonesSell, pivotLevels, input.swingHigh);
  const nearestTarget =
    leadingSide === "BUY"
      ? nearestResistanceLevelAbove(opts.price, input.zonesSell, pivotLevels, input.swingHigh)
      : nearestSupportLevelBelow(opts.price, input.zonesBuy, pivotLevels, input.swingLow);

  const output = service.run({
    symbol: input.symbol,
    timeframeMinutes: input.timeframeMinutes,
    nowMs: opts.nowMs,
    candleCloseTs: input.candleCloseTs,
    timeToCloseMs: opts.timeToCloseMs,
    isCandleClose: opts.isCandleClose,
    // TPO: backtest/replay khong phat hien cham overlay (fill van
    // theo TC-21/22 — D-TPO-07); overlay chi chay o driver realtime
    // (engine.ts runDecision truyen nen vua dong that).
    closedCandle: null,
    closeGapFilled: input.closeGapFilled,
    price: opts.price,
    scores,
    entryRegime: input.entryRegime,
    // DecisionRunInput/Gate lay Regime khong-null; khung HTF chua
    // biet thi map sang UNCERTAIN (giong engine.ts).
    setupRegime: input.setupRegime ?? "UNCERTAIN",
    trendRegime: input.trendRegime ?? "UNCERTAIN",
    regimeConfidence: input.regimeConfidence,
    mtfConflict: mtf.conflict,
    marketOpen: true,
    providerDown: false,
    timeSyncOk: true,
    dataStale: false,
    gapUnpatched: false,
    risk: null,
    riskEnforce: false,
    spread: input.spread,
    atr14: input.atr14,
    invalidation,
    nearestTarget,
    spec: input.spec,
    equity: input.equity,
    riskPct: input.riskPct,
    config: input.config,
  });

  return {
    decision: output.result.decision,
    candidateSide: output.result.candidateSide,
    buyScore: output.result.buyScore,
    sellScore: output.result.sellScore,
    regime: output.result.regime,
    reasons: output.result.reasons,
    code: output.result.code,
    plan: output.plan === null ? null : toDecisionTradePlan(output.plan),
    records: output.records,
    emitted: output.emitted.map((e) => ({ kind: e.kind, side: e.side, code: e.code })),
  };
}

/** ScoreFn that: ScoreCalculator (C1) — truyen thang, khong map. */
export function createRealScoreFn(): ScoreFn {
  return (input: DecisionScoreInput): DecisionScoreOutput => calculateScores(input);
}

/** Map TradePlan that (C3) sang mirror cua backtest (cung truong + kieu). */
export function toDecisionTradePlan(plan: TradePlan): DecisionTradePlan {
  return {
    id: plan.id,
    decisionId: plan.decisionId,
    side: plan.side,
    entry: plan.entry,
    sl: plan.sl,
    tp1: plan.tp1,
    tp2: plan.tp2,
    tp3: plan.tp3,
    rr: plan.rr,
    riskAmount: plan.riskAmount,
    size: plan.size,
    sizeMissingReason: plan.sizeMissingReason,
    invalidation: plan.invalidation,
    expiryTs: plan.expiryTs,
    assumptions: {
      spreadUsd: plan.assumptions.spreadUsd,
      slippageUsd: plan.assumptions.slippageUsd,
      feeUsd: plan.assumptions.feeUsd,
      method: plan.assumptions.method,
      spreadNote: plan.assumptions.spreadNote,
    },
    strategyVersion: plan.strategyVersion,
  };
}

/**
 * DecisionEvaluator that: DecisionService that (Gate 9 cong + may
 * trang thai PRE→CONFIRM/CANCEL). 1 instance / 1 lan chay backtest
 * (state machine theo symbol|TF, giong 1 instance / symbol trong engine).
 */
export class RealDecisionEvaluator {
  private readonly service: DecisionService;

  constructor(config: DecisionConfig) {
    this.service = new DecisionService(config);
  }

  evaluate(input: DecisionEvalInput): DecisionEvalOutput {
    return runRealDecisionEval(this.service, input, {
      isCandleClose: true,
      nowMs: input.candleCloseTs,
      timeToCloseMs: 0,
      price: input.price,
    });
  }
}

/**
 * ReplayEvaluator that cho TC-36 (PR5, buoc 8): CUNG 1 DecisionService
 * instance chay ca 2 duong — tick trong nen (isCandleClose=false,
 * nowMs = moc tick, timeToCloseMs > 0) + dong nen (isCandleClose=true)
 * — giong realtime (engine.ts runDecision goi run() 2 kieu nay).
 * Instance RIENG cho moi lan replay (state machine theo symbol|TF —
 * tai su dung qua 2 lan chay se lech trang thai).
 */
export class RealReplayEvaluator implements ReplayEvaluator {
  private readonly service: DecisionService;

  constructor(config: DecisionConfig) {
    this.service = new DecisionService(config);
  }

  evaluateTick(input: ReplayTickInput): DecisionEvalOutput {
    return runRealDecisionEval(this.service, input, {
      isCandleClose: false,
      nowMs: input.nowMs,
      timeToCloseMs: input.timeToCloseMs,
      price: input.price,
    });
  }

  evaluateClose(input: DecisionEvalInput): DecisionEvalOutput {
    return runRealDecisionEval(this.service, input, {
      isCandleClose: true,
      nowMs: input.candleCloseTs,
      timeToCloseMs: 0,
      price: input.price,
    });
  }
}
