/**
 * Decision Gate — V11-4b §4.
 *
 * Ham thuan: nhan ScoreOutput + trang thai thi truong/du lieu/rui ro,
 * tra quyet dinh + diem DA CHAN TRAN (cap) + ma ly do. KHONG biet
 * license: viec co cuong che gioi han rui ro (Pro Full) do driver
 * truyen riskEnforce; core chi ap dung khi duoc bao.
 *
 * Thu tu 9 cong (§4.2) — cong som thang thi cac cong sau khong chay:
 *  1. thi truong dong / provider down / time-sync -> NO_TRADE
 *     (GATE_MARKET_CLOSED / GATE_PROVIDER_DOWN / GATE_TIME_SYNC).
 *  2. stale / gap chua va / provider down -> NO_TRADE GATE_DATA.
 *  3. warm-up / Σw(A) < 70 -> INSUFFICIENT_DATA.
 *  4. nguong tren diem DA CHAN TRAN (cap sau khi cham diem, truoc
 *     nguong — TC-38) + hysteresis cho candidate dang giu (giu khi
 *     diem >= 70 va chenh >= 10; candidate moi can >= 75 va chenh
 *     >= 15) -> khong dat thi WAIT.
 *  5. regime khung vao lenh HIGH_VOL/UNCERTAIN -> WAIT (tru khi
 *     allowHighVol); RANGE doi S1 cua phia ung vien -> WAIT.
 *  6. MTF conflict -> WAIT + MTF_CONFLICT (khi blockOnConflict).
 *  7. gioi han rui ro -> NO_TRADE RISK_* (chi khi riskEnforce).
 *  8. spread/ATR <= 0,15 qua; > 0,15 -> NO_TRADE GATE_DATA;
 *     spread null -> bo qua + spreadSkipped.
 *  9. invalidation hop le (invalidation != null HOAC atr14 != null)
 *     neu khong -> NO_TRADE GATE_DATA.
 *
 * Diem tra ve: cong 1-3 -> null (panel khong hien diem); tu cong 4
 * tro di -> diem da chan tran. Cap tran: UPTREND -> SELL toi da 60,
 * DOWNTREND -> BUY toi da 60 (TC-38).
 *
 * reasons: mang MA (vd. "MTF_CONFLICT") — panel/i18n dich sang tieng
 * Viet; khong chua cau tieng Viet cung trong core.
 */

import type { Regime } from "@goldpulse/regime";
import type { Decision } from "./types.js";
import type { DecisionParams } from "./strategy-config.js";
import type { RiskAccountCheckResult } from "./risk-account.js";

/** Nguong hysteresis: giu candidate khi diem >= 70 va chenh >= 10. */
export const HYSTERESIS_KEEP_SCORE = 70;
export const HYSTERESIS_KEEP_DIFF = 10;
/** Tran diem khi giao dich nguoc xu huong khung vao lenh (TC-38). */
export const OPPOSITE_TREND_SCORE_CAP = 60;
/** Nguong spread gate (D-61): spread/ATR <= 0,15 qua. */
export const SPREAD_ATR_GATE_MAX = 0.15;

export interface GateInput {
  /** Diem tho tu ScoreCalculator (null khi insufficient/warm-up). */
  buyScore: number | null;
  sellScore: number | null;
  /** true khi ScoreCalculator bao insufficient (warmup hoac Σw(A) < 70). */
  insufficientData: boolean;
  /** Ly do insufficient ("warmup" | "groups" | null). */
  insufficientReason: "warmup" | "groups" | null;
  /** Breakdown S1/S2/S3 moi phia (cho luat RANGE o cong 5). */
  structureBuy: { s1: boolean; s2: boolean; s3: boolean } | null;
  structureSell: { s1: boolean; s2: boolean; s3: boolean } | null;
  /** Regime khung vao lenh / setup / trend. */
  entryRegime: Regime;
  setupRegime: Regime;
  trendRegime: Regime;
  /** true khi setup hoac trend regime nguoc voi phia dang xet. */
  mtfConflict: boolean;
  /** Candidate dang giu tu lan chay truoc (cung nen) — cho hysteresis. */
  heldSide: "BUY" | "SELL" | null;
  /** Nguong + params tu StrategyConfig v1.2.0. */
  buyMin: number;
  sellMin: number;
  minDiff: number;
  params: DecisionParams;
  /** Trang thai thi truong / provider / dong bo gio (cong 1). */
  marketOpen: boolean;
  providerDown: boolean;
  timeSyncOk: boolean;
  /** Du lieu stale hoac co gap chua va (cong 2). */
  dataStale: boolean;
  gapUnpatched: boolean;
  /** Ket qua kiem tra gioi han rui ro (null = khong ap dung). */
  risk: RiskAccountCheckResult | null;
  /** true = cuong che gioi han rui ro (Pro Full); false = Free bo qua. */
  riskEnforce: boolean;
  /** Spread hien tai (don vi gia); null = khong co du lieu. */
  spread: number | null;
  atr14: number | null;
  /** Muc invalidation cua phia ung vien (null = khong co vung). */
  invalidation: number | null;
}

export interface GateResult {
  decision: Decision;
  candidateSide: "BUY" | "SELL" | null;
  /** Diem da chan tran (null khi dung o cong 1-3). */
  buyScore: number | null;
  sellScore: number | null;
  code: string | null;
  reasons: string[];
  spreadSkipped: boolean;
}

/** Chan tran diem nguoc xu huong (TC-38). */
export function applyRegimeCap(
  buyScore: number,
  sellScore: number,
  entryRegime: Regime,
): { buy: number; sell: number; capped: boolean } {
  if (entryRegime === "UPTREND") {
    return {
      buy: buyScore,
      sell: Math.min(sellScore, OPPOSITE_TREND_SCORE_CAP),
      capped: sellScore > OPPOSITE_TREND_SCORE_CAP,
    };
  }
  if (entryRegime === "DOWNTREND") {
    return {
      buy: Math.min(buyScore, OPPOSITE_TREND_SCORE_CAP),
      sell: sellScore,
      capped: buyScore > OPPOSITE_TREND_SCORE_CAP,
    };
  }
  return { buy: buyScore, sell: sellScore, capped: false };
}

export function evaluateGate(input: GateInput): GateResult {
  const noScores: Pick<GateResult, "buyScore" | "sellScore"> = {
    buyScore: null,
    sellScore: null,
  };

  // Cong 1: thi truong / provider / time-sync.
  if (!input.marketOpen) {
    return {
      decision: "NO_TRADE",
      candidateSide: null,
      ...noScores,
      code: "GATE_MARKET_CLOSED",
      reasons: ["GATE_MARKET_CLOSED"],
      spreadSkipped: false,
    };
  }
  if (input.providerDown) {
    return {
      decision: "NO_TRADE",
      candidateSide: null,
      ...noScores,
      code: "GATE_PROVIDER_DOWN",
      reasons: ["GATE_PROVIDER_DOWN"],
      spreadSkipped: false,
    };
  }
  if (!input.timeSyncOk) {
    return {
      decision: "NO_TRADE",
      candidateSide: null,
      ...noScores,
      code: "GATE_TIME_SYNC",
      reasons: ["GATE_TIME_SYNC"],
      spreadSkipped: false,
    };
  }

  // Cong 2: du lieu stale / gap chua va.
  if (input.dataStale || input.gapUnpatched) {
    return {
      decision: "NO_TRADE",
      candidateSide: null,
      ...noScores,
      code: "GATE_DATA",
      reasons: ["GATE_DATA"],
      spreadSkipped: false,
    };
  }

  // Cong 3: warm-up / Σw(A) < 70.
  if (input.insufficientData || input.buyScore === null || input.sellScore === null) {
    return {
      decision: "INSUFFICIENT_DATA",
      candidateSide: null,
      ...noScores,
      code: "INSUFFICIENT_DATA",
      reasons: [input.insufficientReason === "warmup" ? "WARMUP" : "INSUFFICIENT_GROUPS"],
      spreadSkipped: false,
    };
  }

  // Cong 4: chan tran + nguong + hysteresis.
  const capped = applyRegimeCap(input.buyScore, input.sellScore, input.entryRegime);
  const buy = capped.buy;
  const sell = capped.sell;
  const diff = buy - sell;

  let candidateSide: "BUY" | "SELL" | null = null;
  if (input.heldSide === "BUY" && buy >= HYSTERESIS_KEEP_SCORE && diff >= HYSTERESIS_KEEP_DIFF) {
    candidateSide = "BUY";
  } else if (
    input.heldSide === "SELL" &&
    sell >= HYSTERESIS_KEEP_SCORE &&
    -diff >= HYSTERESIS_KEEP_DIFF
  ) {
    candidateSide = "SELL";
  } else if (buy >= input.buyMin && diff >= input.minDiff) {
    candidateSide = "BUY";
  } else if (sell >= input.sellMin && -diff >= input.minDiff) {
    candidateSide = "SELL";
  }

  if (candidateSide === null) {
    return {
      decision: "WAIT",
      candidateSide: null,
      buyScore: buy,
      sellScore: sell,
      code: null,
      reasons: capped.capped ? ["REGIME_CAP"] : ["BELOW_THRESHOLD"],
      spreadSkipped: false,
    };
  }

  // Cong 5: regime khung vao lenh.
  if (input.entryRegime === "HIGH_VOLATILITY" && !input.params.allowHighVol) {
    return {
      decision: "WAIT",
      candidateSide: null,
      buyScore: buy,
      sellScore: sell,
      code: "REGIME_HIGH_VOL",
      reasons: ["REGIME_HIGH_VOL"],
      spreadSkipped: false,
    };
  }
  if (input.entryRegime === "UNCERTAIN" && !input.params.allowHighVol) {
    return {
      decision: "WAIT",
      candidateSide: null,
      buyScore: buy,
      sellScore: sell,
      code: "REGIME_UNCERTAIN",
      reasons: ["REGIME_UNCERTAIN"],
      spreadSkipped: false,
    };
  }
  if (input.entryRegime === "RANGE") {
    const s1 = candidateSide === "BUY" ? input.structureBuy?.s1 : input.structureSell?.s1;
    if (s1 !== true) {
      return {
        decision: "WAIT",
        candidateSide: null,
        buyScore: buy,
        sellScore: sell,
        code: "REGIME_RANGE",
        reasons: ["REGIME_RANGE"],
        spreadSkipped: false,
      };
    }
  }

  // Cong 6: MTF conflict.
  if (input.mtfConflict && input.params.blockOnConflict) {
    return {
      decision: "WAIT",
      candidateSide: null,
      buyScore: buy,
      sellScore: sell,
      code: "MTF_CONFLICT",
      reasons: ["MTF_CONFLICT"],
      spreadSkipped: false,
    };
  }

  // Cong 7: gioi han rui ro (chi khi cuong che — Pro Full).
  if (input.riskEnforce && input.risk !== null && input.risk.blocked && input.risk.code !== null) {
    return {
      decision: "NO_TRADE",
      candidateSide: null,
      buyScore: buy,
      sellScore: sell,
      code: input.risk.code,
      reasons: [input.risk.code],
      spreadSkipped: false,
    };
  }

  // Cong 8: spread gate (D-61).
  let spreadSkipped = false;
  if (input.spread === null || input.atr14 === null || input.atr14 <= 0) {
    spreadSkipped = true;
  } else if (input.spread / input.atr14 > SPREAD_ATR_GATE_MAX) {
    return {
      decision: "NO_TRADE",
      candidateSide: null,
      buyScore: buy,
      sellScore: sell,
      code: "GATE_DATA",
      reasons: ["SPREAD_TOO_WIDE"],
      spreadSkipped: false,
    };
  }

  // Cong 9: invalidation hop le.
  if (input.invalidation === null && input.atr14 === null) {
    return {
      decision: "NO_TRADE",
      candidateSide: null,
      buyScore: buy,
      sellScore: sell,
      code: "GATE_DATA",
      reasons: ["NO_INVALIDATION"],
      spreadSkipped,
    };
  }

  return {
    decision: candidateSide,
    candidateSide,
    buyScore: buy,
    sellScore: sell,
    code: null,
    reasons: capped.capped ? ["REGIME_CAP"] : [],
    spreadSkipped,
  };
}
