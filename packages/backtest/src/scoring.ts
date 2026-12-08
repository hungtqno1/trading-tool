/**
 * Hop dong cham diem + danh gia quyet dinh cho DecisionBacktestRunner —
 * V11-5 §3.2/§3.3 (hop dong C1–C4).
 *
 * RANH GIOI (quan trong): packages/backtest KHONG import implementation
 * cua packages/decision (ScoreCalculator, DecisionService,
 * Decision Gate) — cac kieu duoi day la BAN MIRROR CAU TRUC (structural
 * mirror) cua cac kieu that, giu nguyen ten truong + kieu de adapter o
 * tang app truyen thang khong can map. Implementation that nam o
 * packages/decision; wiring that nam o
 * apps/desktop/src/engine/decision-backtest-adapter.ts.
 *
 * Vi sao Gate + may trang thai khong viet lai trong backtest: Gate 9 cong
 * + may PRE→CONFIRM/CANCEL chi co 1 ban dung duy nhat (DecisionService).
 * Viet lai trong backtest se tao ra 2 ban Gate phai giu dong bo — TC-36
 * (PR5) luc do so 2 implementation khac nhau thay vi so cung 1 engine
 * tren 2 duong du lieu. Runner goi DecisionEvaluator (inject) moi nen
 * dong; evaluator that goi DecisionService.run() voi isCandleClose=true.
 * Xem ADR-0053 muc PR3.
 */

import type { ContractSpec, DecisionEventRecord } from "@goldpulse/core";
import type { OrderBlockZone } from "@goldpulse/indicators";

/** Phia cua 1 quyet dinh / lenh. */
export type DecisionSide = "BUY" | "SELL";

/** Ket qua quyet dinh: mua / ban / cho / khong giao dich / chua du du lieu. */
export type Decision = "BUY" | "SELL" | "WAIT" | "NO_TRADE" | "INSUFFICIENT_DATA";

/** Regime khung (mirror @goldpulse/regime). */
export type Regime = "UPTREND" | "DOWNTREND" | "RANGE" | "HIGH_VOLATILITY" | "UNCERTAIN";

/** Diem thanh phan theo nhom (mirror ScoreBreakdown — D-16: 6 nhom). */
export interface ScoreBreakdown {
  trend: number;
  momentum: number;
  volume: number;
  structure: number;
  volatility: number;
  mtf: number;
}

/** Loai volume (mirror VolumeKind cua ScoreCalculator). */
export type DecisionVolumeKind = "exchange" | "tick" | "none";

/** 1 nen toi gian dung cho S1–S3 (mirror ScoreCandle). */
export interface DecisionScoreCandle {
  ts: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

/** Pivot daily classic (mirror PivotLevels). */
export interface DecisionPivotLevels {
  s1: number;
  s2: number;
  r1: number;
  r2: number;
}

/** Trong so theo nhom (mirror ScoreWeights — tong phai = 100). */
export interface DecisionScoreWeights {
  trend: number;
  momentum: number;
  volume: number;
  structure: number;
  volatility: number;
  mtf: number;
}

/** Trong so mac dinh v1.2.0 (D-16 — mirror DEFAULT_V12_WEIGHTS). */
export const DEFAULT_DECISION_WEIGHTS: DecisionScoreWeights = {
  trend: 25,
  momentum: 20,
  volume: 15,
  structure: 20,
  volatility: 10,
  mtf: 10,
};

/**
 * Dau vao cham diem (mirror ScoreInput cua ScoreCalculator — C1).
 * Runner lap day du tu Indicator Engine (decision-indicators.ts);
 * ScoreFn chi tinh diem, khong tu tinh chi bao.
 */
export interface DecisionScoreInput {
  symbol: string;
  /** Khung vao lenh, tinh bang phut (vd. M15 = 15, H1 = 60, D1 = 1440). */
  entryTfMinutes: number;
  weights: DecisionScoreWeights;
  /** Gia dong hien tai (gia dong luc commit). */
  close: number;
  /** Low nen hien tai (low nen vua dong luc commit) — dung cho S2 retest. */
  low: number;
  /** Nen da dong gan nhat cua khung vao lenh, cu -> moi (toi da 15 nen). */
  closedCandles: readonly DecisionScoreCandle[];
  /** Chua du warm-up -> INSUFFICIENT_DATA. */
  warmupReady: boolean;
  ema50: number | null;
  ema200: number | null;
  ema21: number | null;
  ema55: number | null;
  /** Huong SuperTrend(10, 3); null khi chua tinh duoc. */
  supertrendDirection: "up" | "down" | null;
  adx14: number | null;
  diPlus: number | null;
  diMinus: number | null;
  rsi14: number | null;
  ma9Rsi: number | null;
  macdHist: number | null;
  macdHistPrev: number | null;
  stochK: number | null;
  stochD: number | null;
  atr14: number | null;
  /** Phan vi ATR14 tren 100 nen (0-100); null khi chua du du lieu. */
  atrPercentile: number | null;
  /** Spread (cung don vi gia voi ATR); null khi khong co du lieu spread (D-23). */
  spread: number | null;
  volumeKind: DecisionVolumeKind;
  /** RVOL = volume / SMA20(volume); null khi khong co volume. */
  rvol: number | null;
  /** OBV > EMA20(OBV); null khi khong tinh duoc. */
  obvAboveEma20: boolean | null;
  mfi14: number | null;
  /** Ti le nen volume=0 trong 100 nen dong gan nhat. */
  volumeZeroShare: number;
  zonesBuy: readonly OrderBlockZone[];
  zonesSell: readonly OrderBlockZone[];
  /** Pivot daily classic (S1/S2/R1/R2); null khi chua co pivot. */
  pivot: DecisionPivotLevels | null;
  /** Regime khung thiet lap; null khi chua co. */
  setupRegime: Regime | null;
  /** Regime khung xu huong; null khi chua co. */
  trendRegime: Regime | null;
}

/**
 * Ket qua cham diem (mirror ScoreOutput cua ScoreCalculator — C1).
 * Diem KHONG PHAI xac suat thang.
 */
export interface DecisionScoreOutput {
  buyScore: number;
  sellScore: number;
  breakdownBuy: ScoreBreakdown;
  breakdownSell: ScoreBreakdown;
  applicableGroups: (keyof ScoreBreakdown)[];
  /** true khi chua du warm-up hoac Σw(A) < 70. */
  insufficientData: boolean;
  /** "warmup" | "groups" | null. */
  insufficientReason: "warmup" | "groups" | null;
  structureBuy: { s1: boolean; s2: boolean; s3: boolean };
  structureSell: { s1: boolean; s2: boolean; s3: boolean };
  /** He so spread cua X1 (D-23): 1 / 0,5 / 0. */
  spreadFactor: number;
}

/**
 * ScoreFn — ham cham diem thuan, deterministic (mirror C1).
 * Cung input 2 lan -> output bit-identical (khong Date.now, khong
 * Math.random, khong doc Hub/store) — dieu kien bat buoc cho TC-36.
 * Implementation that: calculateScores (packages/decision), wiring o
 * decision-backtest-adapter.ts. Test dung stub tra diem dung san.
 */
export type ScoreFn = (input: DecisionScoreInput) => DecisionScoreOutput;

/** Version config hien tai (V11-4b, D-16 — mirror CURRENT_STRATEGY_VERSION). */
export const CURRENT_DECISION_CONFIG_VERSION = "v1.2.0";

/**
 * Config chien luoc co version (mirror StrategyConfig — C4).
 * Truong + kieu giong het ban that de adapter truyen thang cho
 * DecisionService ma khong can map.
 */
export interface DecisionConfig {
  id: string;
  /** vd. "v1.2.0" — tang version moi lan doi trong so/nguong. */
  version: string;
  name: string;
  /** ScoreWeights dang JSON; tong = 100. */
  weightsJson: string;
  /** StrategyThresholds dang JSON. */
  thresholdsJson: string;
  /** DecisionParams dang JSON (V11-4b §9.2); config cu co the khong co. */
  paramsJson?: string;
  enabled: boolean;
  /** Epoch ms — thoi diem tao ban nay. */
  createdAt: number;
}

/** Nguong quyet dinh mac dinh v1.2.0 (mirror DEFAULT_STRATEGY_THRESHOLDS). */
export const DEFAULT_DECISION_THRESHOLDS = {
  buyMin: 75,
  sellMin: 75,
  minDiff: 15,
  rrMin: 1.5,
} as const;

/** Tham so van hanh mac dinh v1.2.0 (mirror DEFAULT_DECISION_PARAMS). */
export const DEFAULT_DECISION_PARAMS = {
  preMode: "window",
  leadTimeSec: 60,
  minReactionSec: 10,
  stabilitySec: 3,
  preStaleMs: { gold: 5000, crypto: 3000 },
  allowHighVol: false,
  blockOnConflict: true,
} as const;

/** Tao config mac dinh v1.2.0 moi (mirror createDefaultStrategyConfig). */
export function createDefaultDecisionConfig(
  id: string,
  name: string,
  createdAt: number,
): DecisionConfig {
  return {
    id,
    version: CURRENT_DECISION_CONFIG_VERSION,
    name,
    weightsJson: JSON.stringify(DEFAULT_DECISION_WEIGHTS),
    thresholdsJson: JSON.stringify(DEFAULT_DECISION_THRESHOLDS),
    paramsJson: JSON.stringify(DEFAULT_DECISION_PARAMS),
    enabled: true,
    createdAt,
  };
}

/**
 * Lay trong so cua 1 config (parse weightsJson; loi -> mac dinh v1.2.0).
 * Mirror weightsOf (packages/decision).
 */
export function decisionWeightsOf(config: DecisionConfig): DecisionScoreWeights {
  try {
    const parsed: unknown = JSON.parse(config.weightsJson);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ...DEFAULT_DECISION_WEIGHTS };
    }
    const obj = parsed as Record<string, unknown>;
    const keys: (keyof DecisionScoreWeights)[] = [
      "trend",
      "momentum",
      "volume",
      "structure",
      "volatility",
      "mtf",
    ];
    const out = {} as Record<string, number>;
    let total = 0;
    for (const key of keys) {
      const v = obj[key];
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
        return { ...DEFAULT_DECISION_WEIGHTS };
      }
      out[key] = v;
      total += v;
    }
    if (Math.abs(total - 100) > 1e-9) return { ...DEFAULT_DECISION_WEIGHTS };
    return out as unknown as DecisionScoreWeights;
  } catch {
    return { ...DEFAULT_DECISION_WEIGHTS };
  }
}

/**
 * Ke hoach giao dich (mirror TradePlan — C3, V11-4b §5.1, D-63).
 * Entry/SL/TP/R:R theo D-63; size theo RiskGate (calcLot); SPEC_MISSING
 * -> size + riskAmount null, plan van co day du Entry/SL/TP/R:R.
 */
export interface DecisionTradePlan {
  id: string;
  decisionId: string;
  side: DecisionSide;
  entry: number;
  sl: number;
  tp1: number;
  tp2: number;
  /** TP3 (TPO, D-TPO-01) — mirror TradePlan.tp3. */
  tp3: number;
  /** R:R sau chi phi ((TP1 - entry - chi phi) / (entry - SL + chi phi)). */
  rr: number;
  /** = equity x riskPct; null khi thieu spec (SPEC_MISSING). */
  riskAmount: number | null;
  /** Lot (lam tron xuong theo lot step, kep [min, max]); null khi SPEC_MISSING. */
  size: number | null;
  /** Ly do size null: "SPEC_MISSING" | "SIZE_REJECTED" | null. */
  sizeMissingReason: "SPEC_MISSING" | "SIZE_REJECTED" | null;
  /** Muc gia lam kich ban mat hieu luc; null khi khong co vung. */
  invalidation: number | null;
  /** Moc het han: luc dong nen vao lenh tiep theo sau nen CONFIRM. */
  expiryTs: number;
  assumptions: {
    /** Spread USD/lot khi co; null khi khong co du lieu spread (D-21). */
    spreadUsd: number | null;
    slippageUsd: number;
    /** Phi = 0 o v1.x (chua co mo hinh phi). */
    feeUsd: 0;
    /** "zone" = SL tu vung ho tro/khang cu; "atr-fallback" = SL tu ATR. */
    method: "zone" | "atr-fallback";
    /** Ghi chu ve spread (vd. "không cộng spread (không có dữ liệu spread)"). */
    spreadNote: string | null;
  };
  strategyVersion: string;
}

/**
 * Dau vao danh gia quyet dinh 1 nen dong — runner lap tu snapshot chi
 * bao + diem cua ScoreFn. Evaluator (that = DecisionService) tu tinh
 * leading side (cap TC-38), MTF conflict, invalidation/nearestTarget
 * (tu zones/pivot/swing) roi chay Gate 9 cong + may trang thai o muc
 * nen dong.
 */
export interface DecisionEvalInput {
  symbol: string;
  timeframeMinutes: number;
  /** Moc dong cua nen vua dong (= nowMs — dong ho xac dinh cua backtest). */
  candleCloseTs: number;
  /** Gia dong cua nen vua dong. */
  price: number;
  /** true khi nen vua dong la nen duoc va (gap-filled) — khong CONFIRM. */
  closeGapFilled: boolean;
  /** Diem tu ScoreFn cho nen nay. */
  scores: DecisionScoreOutput;
  entryRegime: Regime;
  setupRegime: Regime | null;
  trendRegime: Regime | null;
  regimeConfidence: number | null;
  /** Vung order-block hien con hieu luc (cho invalidation/TP1). */
  zonesBuy: readonly OrderBlockZone[];
  zonesSell: readonly OrderBlockZone[];
  pivot: DecisionPivotLevels | null;
  /** Swing high/low 5 nen dong gan nhat (cho muc pha/S1–S3). */
  swingHigh: number | null;
  swingLow: number | null;
  atr14: number | null;
  /** Spread hien tai (don vi gia); null = khong co du lieu. */
  spread: number | null;
  /** Spec hop dong da kiem tra dung duoc; null = SPEC_MISSING. */
  spec: ContractSpec | null;
  equity: number;
  /** % von rui ro moi lenh (paper 0,005 — D-2). */
  riskPct: number;
  config: DecisionConfig;
}

/** 1 su kien may trang thai phat ra (PRE/CONFIRM/CANCEL). */
export interface DecisionEmittedEvent {
  kind: "PRE" | "CONFIRM" | "CANCEL";
  side: DecisionSide;
  /** Ma huy (chi CANCEL): SCORE_DROP / GATE_DATA / MTF_CONFLICT / RR_FAILED / RISK_*. */
  code: string | null;
}

/**
 * Ket qua danh gia 1 nen dong (mirror DecisionRunOutput, rut gon cho
 * backtest): quyet dinh + plan + records ghi decision_events (schema C2)
 * + su kien da phat (de runner dem PRE/CONFIRM/CANCEL — TC-28).
 */
export interface DecisionEvalOutput {
  decision: Decision;
  /** Phia candidate (BUY/SELL) khi decision la BUY/SELL; null neu khong co. */
  candidateSide: DecisionSide | null;
  /** Diem 0-100; null khi chua tinh duoc (INSUFFICIENT_DATA / NO_TRADE som). */
  buyScore: number | null;
  sellScore: number | null;
  regime: Regime;
  /** Ma ly do + cau chu — panel luon giai thich duoc "vi sao". */
  reasons: string[];
  /** Ma chan (GATE_DATA / MTF_CONFLICT / SCORE_DROP / RR_FAILED / ...); null khi khong bi chan. */
  code: string | null;
  /** Trade Plan hien hanh (CONFIRM); null khi khong co. */
  plan: DecisionTradePlan | null;
  /** Records ghi vao decision_events (1 record / nen dong + 1 / chuyen trang thai). */
  records: DecisionEventRecord[];
  /** Su kien may trang thai da phat o nen nay (rong khi khong chuyen trang thai). */
  emitted: DecisionEmittedEvent[];
}

/**
 * DecisionEvaluator — Gate 9 cong + may trang thai PRE→CONFIRM/CANCEL
 * o muc nen dong. Implementation that: DecisionService.run() voi
 * isCandleClose=true (wiring o decision-backtest-adapter.ts). Test dung
 * stub tra quyet dinh dung san — runner khong phu thuoc implementation
 * that de test fill/exit/cost/metrics.
 *
 * LUU Y (§3.5): backtest chi goi evaluator 1 lan / nen dong (khong mo
 * phong PRE trong nen — khong co tick that intrabar). Vi vay PRE khong
 * bao gio duoc phat trong backtest; CONFIRM/CANCEL/WAIT la ket qua cuoi
 * nen. Hysteresis giua cac nen dong: candidate KHONG giu qua nen dong
 * (DecisionService xoa candidate o moi lan dong nen — giong realtime,
 * candidate chi ton tai trong 1 nen); xem ADR-0053 muc PR3.
 */
export type DecisionEvaluator = (input: DecisionEvalInput) => DecisionEvalOutput;
