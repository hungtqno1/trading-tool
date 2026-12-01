/**
 * Strategy config version hoa — V11-0 (thiet ke R3 §1.3, doc v1.1
 * §C1, TC-25).
 *
 * Quy tac:
 * - Trong so va nguong CHI luu trong strategy_config (bang
 *   strategy_configs), KHONG hard-code trong code: khong co hang
 *   so trong so nao trong file nay — chi co ham validate.
 * - Doi trong so/nguong -> version moi (vd. "v11.1.0" -> "v11.2.0");
 *   lich su cu giu version tai thoi diem phat (TC-25).
 * - Tong trong so phai = 100; sai tong -> reject (R7 C-05, Critical
 *   neu thieu validate nay).
 *
 * Lam ro ten nguong (ADR-0035 §4): vi du trong thiet ke R3 §1.3
 * viet thresholds `{ buyMin: 75, spreadMin: 15, rrMin: 1.5 }`,
 * nhung doc goc §C dinh nghia so 15 la chenh BUY-SELL toi thieu
 * ("chênh BUY-SELL ≥ 15"), khong phai nguong spread — nen V11-0
 * dung ten `minDiff` (va them `sellMin: 75` vi doc §C yeu cau
 * SELL Score ≥ 75 nhu BUY).
 */

/** Trong so theo nhom (tong phai = 100). Khoi tao §C1: 25/20/15/15/10/10/5. */
export interface ScoreWeights {
  trend: number;
  momentum: number;
  volume: number;
  structure: number;
  volatility: number;
  mtf: number;
  dataQuality: number;
}

/** Nguong quyet dinh (luu dang JSON trong thresholds_json). */
export interface StrategyThresholds {
  /** BUY khi buyScore >= buyMin (preset ban dau: 75). */
  buyMin: number;
  /** SELL khi sellScore >= sellMin (preset ban dau: 75). */
  sellMin: number;
  /** Chenh BUY-SELL toi thieu (preset ban dau: 15). */
  minDiff: number;
  /** R:R toi thieu sau chi phi (preset ban dau: 1.5). */
  rrMin: number;
}

/** 1 ban cau hinh chien luoc co version (bang strategy_configs). */
export interface StrategyConfig {
  id: string;
  /** vd. "v11.1.0" — tang version moi lan doi trong so/nguong. */
  version: string;
  name: string;
  /** ScoreWeights dang JSON; tong = 100. */
  weightsJson: string;
  /** StrategyThresholds dang JSON. */
  thresholdsJson: string;
  enabled: boolean;
  /** Epoch ms — thoi diem tao ban nay. */
  createdAt: number;
}

const WEIGHT_KEYS: readonly (keyof ScoreWeights)[] = [
  "trend",
  "momentum",
  "volume",
  "structure",
  "volatility",
  "mtf",
  "dataQuality",
];

const THRESHOLD_KEYS: readonly (keyof StrategyThresholds)[] = [
  "buyMin",
  "sellMin",
  "minDiff",
  "rrMin",
];

/** Tong trong so phai bang 100 (cho sai so float 1e-9). */
export const SCORE_WEIGHTS_TOTAL = 100;

/** Parse + validate ScoreWeights tu JSON; nem loi khi thieu nhom, sai kieu, am, hoac tong != 100. */
export function parseScoreWeights(json: string): ScoreWeights {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("ScoreWeights JSON khong hop le: phai la object");
  }
  const obj = parsed as Record<string, unknown>;
  const out = {} as Record<string, number>;
  for (const key of WEIGHT_KEYS) {
    const v = obj[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
      throw new Error(
        `ScoreWeights JSON khong hop le: nhom "${key}" thieu hoac khong phai so >= 0`,
      );
    }
    out[key] = v;
  }
  const total = WEIGHT_KEYS.reduce((sum, key) => sum + (out[key] as number), 0);
  if (Math.abs(total - SCORE_WEIGHTS_TOTAL) > 1e-9) {
    throw new Error(`Tong trong so phai = ${SCORE_WEIGHTS_TOTAL}, nhan duoc: ${total}`);
  }
  return out as unknown as ScoreWeights;
}

/** Parse + validate StrategyThresholds tu JSON; nem loi khi thieu nguong hoac gia tri vo ly. */
export function parseStrategyThresholds(json: string): StrategyThresholds {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("StrategyThresholds JSON khong hop le: phai la object");
  }
  const obj = parsed as Record<string, unknown>;
  const out = {} as Record<string, number>;
  for (const key of THRESHOLD_KEYS) {
    const v = obj[key];
    if (typeof v !== "number" || !Number.isFinite(v)) {
      throw new Error(
        `StrategyThresholds JSON khong hop le: nguong "${key}" thieu hoac khong phai so`,
      );
    }
    out[key] = v;
  }
  const buyMin = out["buyMin"] as number;
  const sellMin = out["sellMin"] as number;
  const minDiff = out["minDiff"] as number;
  const rrMin = out["rrMin"] as number;
  if (buyMin <= 0 || buyMin > 100) {
    throw new Error(
      `StrategyThresholds JSON khong hop le: buyMin phai trong (0, 100], nhan duoc: ${buyMin}`,
    );
  }
  if (sellMin <= 0 || sellMin > 100) {
    throw new Error(
      `StrategyThresholds JSON khong hop le: sellMin phai trong (0, 100], nhan duoc: ${sellMin}`,
    );
  }
  if (minDiff < 0) {
    throw new Error(
      `StrategyThresholds JSON khong hop le: minDiff phai >= 0, nhan duoc: ${minDiff}`,
    );
  }
  if (rrMin <= 0) {
    throw new Error(`StrategyThresholds JSON khong hop le: rrMin phai > 0, nhan duoc: ${rrMin}`);
  }
  return out as unknown as StrategyThresholds;
}

/**
 * Validate 1 StrategyConfig; tra ve danh sach loi (rong = hop le).
 * Kiem tra: id/version/name khong rong, weightsJson parse duoc va
 * tong = 100, thresholdsJson parse duoc va hop le, enabled la
 * boolean, createdAt la so >= 0.
 */
export function validateStrategyConfig(config: StrategyConfig): string[] {
  const errors: string[] = [];
  if (config.id === "") errors.push("id khong duoc rong");
  if (config.version === "") errors.push("version khong duoc rong");
  if (config.name === "") errors.push("name khong duoc rong");
  try {
    parseScoreWeights(config.weightsJson);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : "weightsJson khong hop le");
  }
  try {
    parseStrategyThresholds(config.thresholdsJson);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : "thresholdsJson khong hop le");
  }
  if (typeof config.enabled !== "boolean") errors.push("enabled phai la boolean");
  if (
    typeof config.createdAt !== "number" ||
    !Number.isFinite(config.createdAt) ||
    config.createdAt < 0
  ) {
    errors.push("createdAt phai la so >= 0");
  }
  return errors;
}
