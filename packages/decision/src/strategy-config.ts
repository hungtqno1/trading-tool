/**
 * Strategy config version hoa — V11-0 (thiet ke R3 §1.3, doc v1.1
 * §C1, TC-25), cap nhat V11-4b (ADR-0049, D-16/D-22).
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
 * D-16 (V11-4b): bo `dataQuality` khoi ScoreWeights — 6 nhom
 * 25/20/20/15/10/10 (structure 15 -> 20); config luu moi mang
 * version "v1.2.0". Config cu (< v1.2.0) duoc migrate: ap trong so
 * v1.2.0 + dien mac dinh cho field moi (§9.2) + luu version moi;
 * KHONG giu trong so cu (v1.2 thay bang C1 — giu trong so cu la
 * sai cong thuc).
 *
 * Lam ro ten nguong (ADR-0035 §4): vi du trong thiet ke R3 §1.3
 * viet thresholds `{ buyMin: 75, spreadMin: 15, rrMin: 1.5 }`,
 * nhung doc goc §C dinh nghia so 15 la chenh BUY-SELL toi thieu
 * ("chênh BUY-SELL ≥ 15"), khong phai nguong spread — nen V11-0
 * dung ten `minDiff` (va them `sellMin: 75` vi doc §C yeu cau
 * SELL Score ≥ 75 nhu BUY).
 */

/** Trong so theo nhom (tong phai = 100). V11-4b (D-16): 25/20/20/15/10/10. */
export interface ScoreWeights {
  trend: number;
  momentum: number;
  volume: number;
  structure: number;
  volatility: number;
  mtf: number;
}

/** Trong so mac dinh v1.2.0 (D-16). */
export const DEFAULT_V12_WEIGHTS: ScoreWeights = {
  trend: 25,
  momentum: 20,
  volume: 15,
  structure: 20,
  volatility: 10,
  mtf: 10,
};

/** Version config hien tai (V11-4b, D-16). */
export const CURRENT_STRATEGY_VERSION = "v1.2.0";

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

/** Nguong mac dinh (khong doi tu v1.1). */
export const DEFAULT_STRATEGY_THRESHOLDS: StrategyThresholds = {
  buyMin: 75,
  sellMin: 75,
  minDiff: 15,
  rrMin: 1.5,
};

/**
 * Tham so van hanh quyet dinh (V11-4b §9.2) — luu dang JSON trong
 * paramsJson cua StrategyConfig. Deu co mac dinh + validate.
 */
export interface DecisionParams {
  /** Che do PRE cua quyet dinh (§4.4): "window" mac dinh. */
  preMode: "window" | "earliest";
  /** Do dai cua so bao truoc cua quyet dinh (giay). */
  leadTimeSec: number;
  /** Khong PRE khi nen con it hon muc nay (giay). */
  minReactionSec: number;
  /** Candidate on dinh >= so giay nay (va >= so tick tuong ung). */
  stabilitySec: number;
  /**
   * D-22: staleMs rieng cho PRE theo loai tai san — vang
   * (XAUUSD/XAGUSD) 5000 ms, con lai 3000 ms. Doc lap nguong Hub, AND.
   */
  preStaleMs: { gold: number; crypto: number };
  /** HIGH_VOLATILITY/UNCERTAIN -> WAIT khi false (mac dinh false). */
  allowHighVol: boolean;
  /** Xung dot MTF -> WAIT + MTF_CONFLICT khi true (mac dinh true). */
  blockOnConflict: boolean;
}

/** Tham so mac dinh (§9.2). */
export const DEFAULT_DECISION_PARAMS: DecisionParams = {
  preMode: "window",
  leadTimeSec: 60,
  minReactionSec: 10,
  stabilitySec: 3,
  preStaleMs: { gold: 5000, crypto: 3000 },
  allowHighVol: false,
  blockOnConflict: true,
};

/** 1 ban cau hinh chien luoc co version (bang strategy_configs). */
export interface StrategyConfig {
  id: string;
  /** vd. "v1.2.0" — tang version moi lan doi trong so/nguong. */
  version: string;
  name: string;
  /** ScoreWeights dang JSON; tong = 100. */
  weightsJson: string;
  /** StrategyThresholds dang JSON. */
  thresholdsJson: string;
  /**
   * DecisionParams dang JSON (V11-4b §9.2). Config cu khong co
   * field nay -> dien mac dinh khi doc (khong migration DB).
   */
  paramsJson?: string;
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
 * Parse + validate DecisionParams tu JSON; nem loi khi thieu field
 * hoac gia tri vo ly (§9.2).
 */
export function parseDecisionParams(json: string): DecisionParams {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("DecisionParams JSON khong hop le: phai la object");
  }
  const obj = parsed as Record<string, unknown>;
  const preMode = obj["preMode"];
  if (preMode !== "window" && preMode !== "earliest") {
    throw new Error(
      `DecisionParams JSON khong hop le: preMode phai la "window" hoac "earliest", nhan duoc: ${String(preMode)}`,
    );
  }
  const num = (key: string): number => {
    const v = obj[key];
    if (typeof v !== "number" || !Number.isFinite(v)) {
      throw new Error(`DecisionParams JSON khong hop le: "${key}" thieu hoac khong phai so`);
    }
    return v;
  };
  const leadTimeSec = num("leadTimeSec");
  const minReactionSec = num("minReactionSec");
  const stabilitySec = num("stabilitySec");
  const stale = obj["preStaleMs"] as Record<string, unknown> | null;
  if (typeof stale !== "object" || stale === null) {
    throw new Error('DecisionParams JSON khong hop le: "preStaleMs" thieu hoac khong phai object');
  }
  const gold = stale["gold"];
  const crypto = stale["crypto"];
  if (typeof gold !== "number" || !Number.isFinite(gold) || gold <= 0) {
    throw new Error(
      `DecisionParams JSON khong hop le: preStaleMs.gold phai la so > 0, nhan duoc: ${String(gold)}`,
    );
  }
  if (typeof crypto !== "number" || !Number.isFinite(crypto) || crypto <= 0) {
    throw new Error(
      `DecisionParams JSON khong hop le: preStaleMs.crypto phai la so > 0, nhan duoc: ${String(crypto)}`,
    );
  }
  if (leadTimeSec <= 0) {
    throw new Error(
      `DecisionParams JSON khong hop le: leadTimeSec phai > 0, nhan duoc: ${leadTimeSec}`,
    );
  }
  if (!Number.isInteger(minReactionSec) || minReactionSec < 0) {
    throw new Error(
      `DecisionParams JSON khong hop le: minReactionSec phai la so nguyen >= 0, nhan duoc: ${minReactionSec}`,
    );
  }
  if (stabilitySec < 0) {
    throw new Error(
      `DecisionParams JSON khong hop le: stabilitySec phai >= 0, nhan duoc: ${stabilitySec}`,
    );
  }
  if (typeof obj["allowHighVol"] !== "boolean") {
    throw new Error('DecisionParams JSON khong hop le: "allowHighVol" phai la boolean');
  }
  if (typeof obj["blockOnConflict"] !== "boolean") {
    throw new Error('DecisionParams JSON khong hop le: "blockOnConflict" phai la boolean');
  }
  return {
    preMode,
    leadTimeSec,
    minReactionSec,
    stabilitySec,
    preStaleMs: { gold, crypto },
    allowHighVol: obj["allowHighVol"] as boolean,
    blockOnConflict: obj["blockOnConflict"] as boolean,
  };
}

/**
 * Validate 1 StrategyConfig; tra ve danh sach loi (rong = hop le).
 * Kiem tra: id/version/name khong rong, weightsJson parse duoc va
 * tong = 100, thresholdsJson parse duoc va hop le, paramsJson (neu
 * co) parse duoc va hop le, enabled la boolean, createdAt la so >= 0.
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
  if (config.paramsJson !== undefined) {
    try {
      parseDecisionParams(config.paramsJson);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : "paramsJson khong hop le");
    }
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

/**
 * Lay DecisionParams cua 1 config: co paramsJson thi parse (loi ->
 * mac dinh), khong co (config cu) thi mac dinh (§9.2: dien luc doc,
 * khong migration DB cho config).
 */
export function decisionParamsOf(config: StrategyConfig): DecisionParams {
  if (config.paramsJson === undefined) return { ...DEFAULT_DECISION_PARAMS };
  try {
    return parseDecisionParams(config.paramsJson);
  } catch {
    return { ...DEFAULT_DECISION_PARAMS };
  }
}

/** Lay ScoreWeights cua 1 config (parse weightsJson; loi -> mac dinh v1.2.0). */
export function weightsOf(config: StrategyConfig): ScoreWeights {
  try {
    return parseScoreWeights(config.weightsJson);
  } catch {
    return { ...DEFAULT_V12_WEIGHTS };
  }
}

/** Lay StrategyThresholds cua 1 config (parse thresholdsJson; loi -> mac dinh). */
export function thresholdsOf(config: StrategyConfig): StrategyThresholds {
  try {
    return parseStrategyThresholds(config.thresholdsJson);
  } catch {
    return { ...DEFAULT_STRATEGY_THRESHOLDS };
  }
}

/**
 * Migrate config cu (< v1.2.0) len v1.2.0 (§9.1): ap trong so v1.2.0,
 * dien mac dinh cho field moi, luu version moi. Config da o v1.2.0
 * thi tra nguyen (khong doi). Lich su quyet dinh cu giu
 * strategyVersion tai thoi diem phat (TC-25) — ham nay chi doi
 * config, khong doi lich su.
 */
export function migrateStrategyConfig(config: StrategyConfig): StrategyConfig {
  if (config.version === CURRENT_STRATEGY_VERSION) return config;
  return {
    ...config,
    version: CURRENT_STRATEGY_VERSION,
    weightsJson: JSON.stringify(DEFAULT_V12_WEIGHTS),
    paramsJson: JSON.stringify(DEFAULT_DECISION_PARAMS),
  };
}

/** Tao config mac dinh v1.2.0 moi (dung khi luu config lan dau). */
export function createDefaultStrategyConfig(
  id: string,
  name: string,
  createdAt: number,
): StrategyConfig {
  return {
    id,
    version: CURRENT_STRATEGY_VERSION,
    name,
    weightsJson: JSON.stringify(DEFAULT_V12_WEIGHTS),
    thresholdsJson: JSON.stringify(DEFAULT_STRATEGY_THRESHOLDS),
    paramsJson: JSON.stringify(DEFAULT_DECISION_PARAMS),
    enabled: true,
    createdAt,
  };
}
