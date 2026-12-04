import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_V12_WEIGHTS } from "./index.js";
import type { DecisionParams } from "./index.js";
import { applyRegimeCap, calculateScores, evaluateGate, type GateInput } from "./index.js";
import type { ScoreInput } from "./index.js";
import type { Regime } from "@goldpulse/regime";

/**
 * TC-38 — V11-4b §12.2/§12.5: entry TF UPTREND + dieu kien SELL thoa het
 * -> SELL Score tho bi CHAN TRAN 60, khong co tin hieu SELL.
 *
 * Input lay tu fixtures/tc38_sell_capped.json (ScoreInput + Gate lam tay,
 * xem ghi chu phuong phap trong file sinh /tmp/gen_tc38.py va
 * fixtures/README.md). Raw SELL = 100 (trend/momentum/structure/mtf = 1,
 * X1 = 1, A = 85), raw BUY = 11,76 (chi X1 = 1).
 */

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const FIXTURE_JSON = join(REPO_ROOT, "fixtures", "tc38_sell_capped.json");

interface FixtureGate {
  entryRegime: Regime;
  setupRegime: Regime;
  trendRegime: Regime;
  mtfConflict: boolean;
  heldSide: "BUY" | "SELL" | null;
  buyMin: number;
  sellMin: number;
  minDiff: number;
  params: DecisionParams;
  marketOpen: boolean;
  providerDown: boolean;
  timeSyncOk: boolean;
  dataStale: boolean;
  gapUnpatched: boolean;
  riskEnforce: boolean;
  spread: number | null;
  atr14: number | null;
  invalidation: number | null;
}

interface FixtureFile {
  meta: { test: string; design: string; source: string; method: string };
  scoreInput: ScoreInput;
  gate: FixtureGate;
  expected: {
    rawBuyScore: number;
    rawSellScore: number;
    cappedSellScore: number;
    decision: string;
    reasons: string[];
  };
}

function loadFixture(): FixtureFile {
  return JSON.parse(readFileSync(FIXTURE_JSON, "utf-8")) as FixtureFile;
}

const FIXTURE = loadFixture();
const SCORES = calculateScores(FIXTURE.scoreInput);

function gateInput(): GateInput {
  const g = FIXTURE.gate;
  return {
    buyScore: SCORES.buyScore,
    sellScore: SCORES.sellScore,
    insufficientData: SCORES.insufficientData,
    insufficientReason: SCORES.insufficientReason,
    structureBuy: SCORES.structureBuy,
    structureSell: SCORES.structureSell,
    entryRegime: g.entryRegime,
    setupRegime: g.setupRegime,
    trendRegime: g.trendRegime,
    mtfConflict: g.mtfConflict,
    heldSide: g.heldSide,
    buyMin: g.buyMin,
    sellMin: g.sellMin,
    minDiff: g.minDiff,
    params: g.params,
    marketOpen: g.marketOpen,
    providerDown: g.providerDown,
    timeSyncOk: g.timeSyncOk,
    dataStale: g.dataStale,
    gapUnpatched: g.gapUnpatched,
    risk: null,
    riskEnforce: g.riskEnforce,
    spread: g.spread,
    atr14: g.atr14,
    invalidation: g.invalidation,
  };
}

describe("TC-38 — SELL bi chan tran 60 trong UPTREND (fixture file)", () => {
  it("fixture dung trong so v1.2.0 mac dinh", () => {
    expect(FIXTURE.meta.test).toBe("TC-38");
    expect(FIXTURE.scoreInput.weights).toEqual(DEFAULT_V12_WEIGHTS);
  });

  it("ScoreCalculator: raw SELL = 100, raw BUY = 11,76; S1–S3 SELL dat het", () => {
    expect(SCORES.insufficientData).toBe(false);
    expect(SCORES.buyScore).toBeCloseTo(FIXTURE.expected.rawBuyScore, 2);
    expect(SCORES.sellScore).toBeCloseTo(FIXTURE.expected.rawSellScore, 2);
    expect(SCORES.structureSell).toEqual({ s1: true, s2: true, s3: true });
    expect(SCORES.structureBuy).toEqual({ s1: false, s2: false, s3: false });
    expect(SCORES.breakdownSell).toEqual({
      trend: 100,
      momentum: 100,
      volume: 0,
      structure: 100,
      volatility: 100,
      mtf: 100,
    });
  });

  it("applyRegimeCap: SELL 100 -> 60 trong UPTREND, BUY giu nguyen", () => {
    const capped = applyRegimeCap(SCORES.buyScore, SCORES.sellScore, "UPTREND");
    expect(capped.sell).toBe(FIXTURE.expected.cappedSellScore);
    expect(capped.buy).toBe(SCORES.buyScore);
    expect(capped.capped).toBe(true);
  });

  it("evaluateGate: SELL chan 60 < 75 -> WAIT, ly do REGIME_CAP, khong candidate", () => {
    const r = evaluateGate(gateInput());
    expect(r.decision).toBe(FIXTURE.expected.decision);
    expect(r.candidateSide).toBeNull();
    expect(r.sellScore).toBe(FIXTURE.expected.cappedSellScore);
    expect(r.buyScore).toBeCloseTo(FIXTURE.expected.rawBuyScore, 2);
    expect(r.reasons).toEqual(FIXTURE.expected.reasons);
  });
});
