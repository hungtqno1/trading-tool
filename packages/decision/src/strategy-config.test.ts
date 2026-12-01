import { describe, expect, it } from "vitest";
import {
  SCORE_WEIGHTS_TOTAL,
  parseScoreWeights,
  parseStrategyThresholds,
  validateStrategyConfig,
  type StrategyConfig,
} from "./index.js";

const WEIGHTS_OK =
  '{"trend":25,"momentum":20,"volume":15,"structure":15,"volatility":10,"mtf":10,"dataQuality":5}';
const THRESHOLDS_OK = '{"buyMin":75,"sellMin":75,"minDiff":15,"rrMin":1.5}';

function validConfig(overrides: Partial<StrategyConfig> = {}): StrategyConfig {
  return {
    id: "cfg-1",
    version: "v11.1.0",
    name: "Mac dinh v1.1",
    weightsJson: WEIGHTS_OK,
    thresholdsJson: THRESHOLDS_OK,
    enabled: true,
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe("parseScoreWeights — tong phai = 100 (R7 C-05)", () => {
  it("SCORE_WEIGHTS_TOTAL = 100; trong so khoi tao 25/20/15/15/10/10/5 parse duoc", () => {
    expect(SCORE_WEIGHTS_TOTAL).toBe(100);
    expect(parseScoreWeights(WEIGHTS_OK)).toEqual({
      trend: 25,
      momentum: 20,
      volume: 15,
      structure: 15,
      volatility: 10,
      mtf: 10,
      dataQuality: 5,
    });
  });

  it("tong != 100 thi reject (khong chap nhan am tham)", () => {
    expect(() =>
      parseScoreWeights(
        '{"trend":25,"momentum":20,"volume":15,"structure":15,"volatility":10,"mtf":10,"dataQuality":4}',
      ),
    ).toThrow(/Tong trong so phai = 100/);
    expect(() =>
      parseScoreWeights(
        '{"trend":30,"momentum":20,"volume":15,"structure":15,"volatility":10,"mtf":10,"dataQuality":5}',
      ),
    ).toThrow(/Tong trong so phai = 100/);
  });

  it("thieu nhom, nhom am hoac sai kieu thi reject", () => {
    expect(() =>
      parseScoreWeights(
        '{"trend":25,"momentum":20,"volume":15,"structure":15,"volatility":10,"mtf":10}',
      ),
    ).toThrow(/dataQuality/);
    expect(() =>
      parseScoreWeights(
        '{"trend":25,"momentum":20,"volume":15,"structure":15,"volatility":10,"mtf":11,"dataQuality":-1}',
      ),
    ).toThrow(/mtf|dataQuality/);
    expect(() =>
      parseScoreWeights(
        '{"trend":25,"momentum":20,"volume":15,"structure":15,"volatility":10,"mtf":10,"dataQuality":"5"}',
      ),
    ).toThrow(/dataQuality/);
    expect(() => parseScoreWeights("{khong phai json")).toThrow();
    expect(() => parseScoreWeights("[25,20,15,15,10,10,5]")).toThrow();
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

describe("validateStrategyConfig", () => {
  it("config hop le thi khong co loi", () => {
    expect(validateStrategyConfig(validConfig())).toEqual([]);
  });

  it("trong so tong != 100 thi co loi", () => {
    const errors = validateStrategyConfig(
      validConfig({
        weightsJson:
          '{"trend":25,"momentum":20,"volume":15,"structure":15,"volatility":10,"mtf":10,"dataQuality":4}',
      }),
    );
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join(" ")).toMatch(/Tong trong so phai = 100/);
  });

  it("thresholds sai, id/version/name rong, enabled sai kieu, createdAt am thi co loi", () => {
    expect(
      validateStrategyConfig(
        validConfig({ thresholdsJson: '{"buyMin":0,"sellMin":75,"minDiff":15,"rrMin":1.5}' }),
      ).length,
    ).toBeGreaterThan(0);
    expect(validateStrategyConfig(validConfig({ weightsJson: "{vo" })).length).toBeGreaterThan(0);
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
});
