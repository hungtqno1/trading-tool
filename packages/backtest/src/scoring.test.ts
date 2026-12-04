import { describe, expect, it } from "vitest";
import {
  CURRENT_DECISION_CONFIG_VERSION,
  DEFAULT_DECISION_WEIGHTS,
  createDefaultDecisionConfig,
  decisionWeightsOf,
  type DecisionConfig,
} from "./scoring.js";

function configWithWeights(weightsJson: string): DecisionConfig {
  return {
    id: "test",
    version: CURRENT_DECISION_CONFIG_VERSION,
    name: "Test",
    weightsJson,
    thresholdsJson: JSON.stringify({ buyMin: 75, sellMin: 75, minDiff: 15, rrMin: 1.5 }),
    enabled: true,
    createdAt: 0,
  };
}

describe("createDefaultDecisionConfig", () => {
  it("tao config mac dinh v1.2.0 (D-16: trong so 25/20/15/20/10/10, nguong 75/15, rrMin 1.5)", () => {
    const cfg = createDefaultDecisionConfig("cfg-1", "Mac dinh v1.2.0", 1_700_000_000_000);
    expect(cfg.version).toBe("v1.2.0");
    expect(decisionWeightsOf(cfg)).toEqual(DEFAULT_DECISION_WEIGHTS);
    expect(JSON.parse(cfg.thresholdsJson)).toEqual({
      buyMin: 75,
      sellMin: 75,
      minDiff: 15,
      rrMin: 1.5,
    });
    expect(JSON.parse(cfg.paramsJson as string)).toMatchObject({
      preMode: "window",
      allowHighVol: false,
      blockOnConflict: true,
    });
    expect(cfg.enabled).toBe(true);
  });
});

describe("decisionWeightsOf", () => {
  it("parse weightsJson hop le (tong = 100)", () => {
    const cfg = configWithWeights(
      JSON.stringify({
        trend: 30,
        momentum: 20,
        volume: 10,
        structure: 20,
        volatility: 10,
        mtf: 10,
      }),
    );
    expect(decisionWeightsOf(cfg)).toEqual({
      trend: 30,
      momentum: 20,
      volume: 10,
      structure: 20,
      volatility: 10,
      mtf: 10,
    });
  });

  it("JSON loi -> ve mac dinh (khong bia trong so)", () => {
    expect(decisionWeightsOf(configWithWeights("khong-phai-json"))).toEqual(
      DEFAULT_DECISION_WEIGHTS,
    );
  });

  it("tong != 100 -> ve mac dinh", () => {
    const cfg = configWithWeights(
      JSON.stringify({
        trend: 30,
        momentum: 20,
        volume: 15,
        structure: 20,
        volatility: 10,
        mtf: 10,
      }),
    );
    expect(decisionWeightsOf(cfg)).toEqual(DEFAULT_DECISION_WEIGHTS);
  });

  it("trong so am hoac thieu nhom -> ve mac dinh", () => {
    const negative = configWithWeights(
      JSON.stringify({
        trend: -5,
        momentum: 20,
        volume: 15,
        structure: 20,
        volatility: 10,
        mtf: 40,
      }),
    );
    expect(decisionWeightsOf(negative)).toEqual(DEFAULT_DECISION_WEIGHTS);
    const missing = configWithWeights(
      JSON.stringify({ trend: 25, momentum: 20, volume: 15, structure: 20, volatility: 20 }),
    );
    expect(decisionWeightsOf(missing)).toEqual(DEFAULT_DECISION_WEIGHTS);
  });
});
