import { describe, expect, it } from "vitest";
import {
  CURRENT_STRATEGY_VERSION,
  DEFAULT_DECISION_PARAMS,
  DEFAULT_V12_WEIGHTS,
  SCORE_WEIGHTS_TOTAL,
  createDefaultStrategyConfig,
  decisionParamsOf,
  migrateStrategyConfig,
  parseDecisionParams,
  parseScoreWeights,
  parseStrategyThresholds,
  validateStrategyConfig,
  type StrategyConfig,
} from "./index.js";

/** V11-4b (D-16): 6 nhom 25/20/20/15/10/10, khong dataQuality. */
const WEIGHTS_OK = '{"trend":25,"momentum":20,"volume":15,"structure":20,"volatility":10,"mtf":10}';
const THRESHOLDS_OK = '{"buyMin":75,"sellMin":75,"minDiff":15,"rrMin":1.5}';
const PARAMS_OK =
  '{"preMode":"window","leadTimeSec":60,"minReactionSec":10,"stabilitySec":3,"preStaleMs":{"gold":5000,"crypto":3000},"allowHighVol":false,"blockOnConflict":true}';

function validConfig(overrides: Partial<StrategyConfig> = {}): StrategyConfig {
  return {
    id: "cfg-1",
    version: "v1.2.0",
    name: "Mac dinh v1.2",
    weightsJson: WEIGHTS_OK,
    thresholdsJson: THRESHOLDS_OK,
    paramsJson: PARAMS_OK,
    enabled: true,
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe("parseScoreWeights — tong phai = 100 (R7 C-05), D-16: 6 nhom", () => {
  it("SCORE_WEIGHTS_TOTAL = 100; trong so v1.2.0 25/20/20/15/10/10 parse duoc", () => {
    expect(SCORE_WEIGHTS_TOTAL).toBe(100);
    expect(parseScoreWeights(WEIGHTS_OK)).toEqual({
      trend: 25,
      momentum: 20,
      volume: 15,
      structure: 20,
      volatility: 10,
      mtf: 10,
    });
    expect(DEFAULT_V12_WEIGHTS).toEqual({
      trend: 25,
      momentum: 20,
      volume: 15,
      structure: 20,
      volatility: 10,
      mtf: 10,
    });
  });

  it("tong != 100 thi reject (khong chap nhan am tham)", () => {
    expect(() =>
      parseScoreWeights(
        '{"trend":25,"momentum":20,"volume":15,"structure":20,"volatility":10,"mtf":9}',
      ),
    ).toThrow(/Tong trong so phai = 100/);
    expect(() =>
      parseScoreWeights(
        '{"trend":30,"momentum":20,"volume":15,"structure":20,"volatility":10,"mtf":10}',
      ),
    ).toThrow(/Tong trong so phai = 100/);
  });

  it("thieu nhom, nhom am hoac sai kieu thi reject (dataQuality cu khong con la nhom)", () => {
    expect(() =>
      parseScoreWeights('{"trend":25,"momentum":20,"volume":15,"structure":20,"volatility":10}'),
    ).toThrow(/mtf/);
    expect(() =>
      parseScoreWeights(
        '{"trend":25,"momentum":20,"volume":15,"structure":20,"volatility":10,"mtf":11}',
      ),
    ).toThrow(/Tong trong so phai = 100/);
    expect(() =>
      parseScoreWeights(
        '{"trend":25,"momentum":20,"volume":15,"structure":20,"volatility":10,"mtf":-1}',
      ),
    ).toThrow(/mtf/);
    expect(() => parseScoreWeights("{khong phai json")).toThrow();
    expect(() => parseScoreWeights("[25,20,15,20,10,10]")).toThrow();
    expect(() => parseScoreWeights("null")).toThrow();
  });
});

describe("parseStrategyThresholds", () => {
  it("nguong preset 75/75/15/1.5 parse duoc", () => {
    expect(parseStrategyThresholds(THRESHOLDS_OK)).toEqual({
      buyMin: 75,
      sellMin: 75,
      minDiff: 15,
      rrMin: 1.5,
    });
  });

  it("nguong vo ly thi reject", () => {
    expect(() =>
      parseStrategyThresholds('{"buyMin":0,"sellMin":75,"minDiff":15,"rrMin":1.5}'),
    ).toThrow(/buyMin/);
    expect(() =>
      parseStrategyThresholds('{"buyMin":101,"sellMin":75,"minDiff":15,"rrMin":1.5}'),
    ).toThrow(/buyMin/);
    expect(() =>
      parseStrategyThresholds('{"buyMin":75,"sellMin":0,"minDiff":15,"rrMin":1.5}'),
    ).toThrow(/sellMin/);
    expect(() =>
      parseStrategyThresholds('{"buyMin":75,"sellMin":75,"minDiff":-1,"rrMin":1.5}'),
    ).toThrow(/minDiff/);
    expect(() =>
      parseStrategyThresholds('{"buyMin":75,"sellMin":75,"minDiff":15,"rrMin":0}'),
    ).toThrow(/rrMin/);
    expect(() => parseStrategyThresholds('{"buyMin":75,"sellMin":75,"minDiff":15}')).toThrow(
      /rrMin/,
    );
    expect(() => parseStrategyThresholds("{khong phai json")).toThrow();
  });
});

describe("parseDecisionParams — V11-4b §9.2", () => {
  it("params mac dinh parse duoc", () => {
    expect(parseDecisionParams(PARAMS_OK)).toEqual(DEFAULT_DECISION_PARAMS);
    expect(DEFAULT_DECISION_PARAMS).toEqual({
      preMode: "window",
      leadTimeSec: 60,
      minReactionSec: 10,
      stabilitySec: 3,
      preStaleMs: { gold: 5000, crypto: 3000 },
      allowHighVol: false,
      blockOnConflict: true,
    });
  });

  it("preMode sai, so am hoac sai kieu thi reject", () => {
    expect(() => parseDecisionParams(PARAMS_OK.replace('"window"', '"soon"'))).toThrow(/preMode/);
    expect(() =>
      parseDecisionParams(PARAMS_OK.replace('"leadTimeSec":60', '"leadTimeSec":0')),
    ).toThrow(/leadTimeSec/);
    expect(() =>
      parseDecisionParams(PARAMS_OK.replace('"minReactionSec":10', '"minReactionSec":-1')),
    ).toThrow(/minReactionSec/);
    expect(() => parseDecisionParams(PARAMS_OK.replace('"gold":5000', '"gold":0'))).toThrow(
      /preStaleMs\.gold/,
    );
    expect(() =>
      parseDecisionParams(PARAMS_OK.replace('"allowHighVol":false', '"allowHighVol":"no"')),
    ).toThrow(/allowHighVol/);
    expect(() => parseDecisionParams("{khong phai json")).toThrow();
  });
});

describe("validateStrategyConfig", () => {
  it("config hop le thi khong co loi", () => {
    expect(validateStrategyConfig(validConfig())).toEqual([]);
  });

  it("trong so tong != 100 thi co loi", () => {
    const errors = validateStrategyConfig(
      validConfig({
        weightsJson:
          '{"trend":25,"momentum":20,"volume":15,"structure":20,"volatility":10,"mtf":9}',
      }),
    );
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join(" ")).toMatch(/Tong trong so phai = 100/);
  });

  it("thresholds sai, params sai, id/version/name rong, enabled sai kieu, createdAt am thi co loi", () => {
    expect(
      validateStrategyConfig(
        validConfig({ thresholdsJson: '{"buyMin":0,"sellMin":75,"minDiff":15,"rrMin":1.5}' }),
      ).length,
    ).toBeGreaterThan(0);
    expect(validateStrategyConfig(validConfig({ weightsJson: "{vo" })).length).toBeGreaterThan(0);
    expect(
      validateStrategyConfig(validConfig({ paramsJson: '{"preMode":"soon"}' })).length,
    ).toBeGreaterThan(0);
    expect(validateStrategyConfig(validConfig({ id: "" }))).toContain("id khong duoc rong");
    expect(validateStrategyConfig(validConfig({ version: "" }))).toContain(
      "version khong duoc rong",
    );
    expect(validateStrategyConfig(validConfig({ name: "" }))).toContain("name khong duoc rong");
    expect(validateStrategyConfig(validConfig({ enabled: "yes" as unknown as boolean }))).toContain(
      "enabled phai la boolean",
    );
    expect(validateStrategyConfig(validConfig({ createdAt: -1 }))).toContain(
      "createdAt phai la so >= 0",
    );
  });

  it("config cu khong co paramsJson van hop le (dien mac dinh khi doc)", () => {
    const { paramsJson: _dropped, ...old } = validConfig();
    expect(validateStrategyConfig(old)).toEqual([]);
    expect(decisionParamsOf(old)).toEqual(DEFAULT_DECISION_PARAMS);
  });
});

describe("migrateStrategyConfig + createDefaultStrategyConfig — D-16 §9.1", () => {
  it("config v1.1 cu (7 nhom) migrate len v1.2.0: trong so moi + params mac dinh", () => {
    const old: StrategyConfig = {
      id: "cfg-1",
      version: "v11.1.0",
      name: "Mac dinh v1.1",
      weightsJson:
        '{"trend":25,"momentum":20,"volume":15,"structure":15,"volatility":10,"mtf":10,"dataQuality":5}',
      thresholdsJson: THRESHOLDS_OK,
      enabled: true,
      createdAt: 1_700_000_000_000,
    };
    const migrated = migrateStrategyConfig(old);
    expect(migrated.version).toBe("v1.2.0");
    expect(parseScoreWeights(migrated.weightsJson)).toEqual(DEFAULT_V12_WEIGHTS);
    expect(decisionParamsOf(migrated)).toEqual(DEFAULT_DECISION_PARAMS);
    // Nguong giu nguyen.
    expect(parseStrategyThresholds(migrated.thresholdsJson)).toEqual({
      buyMin: 75,
      sellMin: 75,
      minDiff: 15,
      rrMin: 1.5,
    });
  });

  it("config da v1.2.0 thi khong doi", () => {
    const cfg = validConfig();
    expect(migrateStrategyConfig(cfg)).toBe(cfg);
  });

  it("createDefaultStrategyConfig tao config v1.2.0 hop le", () => {
    expect(CURRENT_STRATEGY_VERSION).toBe("v1.2.0");
    const cfg = createDefaultStrategyConfig("cfg-new", "Mac dinh v1.2", 1_700_000_000_000);
    expect(cfg.version).toBe("v1.2.0");
    expect(validateStrategyConfig(cfg)).toEqual([]);
  });
});
