import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";
import { adxDef } from "../adx.js";
import { atrDef } from "../atr.js";
import { bollingerDef } from "../bollinger.js";
import { emaCloudDef } from "../ema-cloud.js";
import { macdDef } from "../macd.js";
import { rsiDef } from "../rsi.js";
import { stochasticDef } from "../stochastic.js";
import { supertrendDef } from "../supertrend.js";
import weightsJson from "./weights-v1.json";

/**
 * AI du bao xu huong (`ai-trend`) — docs/ai-model.md muc 1, ADR-0008.
 *
 * Hoi quy logistic da lop (softmax) tuyen tinh, 3 lop up/sideways/down,
 * 10 dac trung theo dung thu tu trong file trong so. Suy luan dong bo,
 * xac dinh, KHONG goi API AI ben ngoai luc chay. Trong so doc truc tiep
 * tu `weights-v1.json` (nguon duy nhat — khong hard-code so vao code);
 * huan luyen lai chi can thay file JSON.
 *
 * Moi dau ra gan nhan "Khong phai khuyen nghi dau tu" o tang hien thi
 * (GĐ3); signalNote o registry noi ro dieu nay. Mo hinh huan luyen
 * tren BTCUSDT M1 — dung cho XAUUSD chi la diem khoi dau (xem tai lieu).
 * Han che da biet: mo hinh khong bao gio doan lop "sideways" theo
 * argmax — UI phai hien thi ca 3 xac suat, khong chi nhan argmax.
 *
 * Market-context KHONG dung o v1 (ADR-0008 quyet dinh 5): khong co
 * phuong thuc setEventContext o day.
 */

export interface AiTrendParams {
  /** Phien ban trong so; chi "v1" duoc ho tro (trong so nam trong file JSON). */
  modelVersion: string;
}

/** Trong so da kiem dinh hinh dang luc nap (chi doc tu weights-v1.json). */
interface AiTrendWeights {
  version: string;
  features: readonly string[];
  mean: readonly number[];
  std: readonly number[];
  weights: readonly (readonly number[])[];
  bias: readonly number[];
  warmup: number;
}

function loadWeights(raw: unknown): AiTrendWeights {
  const w = raw as {
    version?: unknown;
    features?: unknown;
    feature_mean?: unknown;
    feature_std?: unknown;
    weights?: unknown;
    bias?: unknown;
    warmup_candles?: unknown;
  };
  const isNumArray = (v: unknown): v is readonly number[] =>
    Array.isArray(v) && v.every((x) => typeof x === "number" && Number.isFinite(x));
  const isStrArray = (v: unknown): v is readonly string[] =>
    Array.isArray(v) && v.every((x) => typeof x === "string");
  if (
    typeof w.version !== "string" ||
    !isStrArray(w.features) ||
    w.features.length !== 10 ||
    !isNumArray(w.feature_mean) ||
    w.feature_mean.length !== 10 ||
    !isNumArray(w.feature_std) ||
    w.feature_std.length !== 10 ||
    !Array.isArray(w.weights) ||
    w.weights.length !== 3 ||
    !w.weights.every((row) => isNumArray(row) && row.length === 10) ||
    !isNumArray(w.bias) ||
    w.bias.length !== 3 ||
    typeof w.warmup_candles !== "number" ||
    !Number.isInteger(w.warmup_candles) ||
    w.warmup_candles < 1
  ) {
    throw new Error(
      "AI trend: file weights-v1.json khong dung dinh dang ky vong (3x10, 10 dac trung)",
    );
  }
  return {
    version: w.version,
    features: w.features,
    mean: w.feature_mean,
    std: w.feature_std,
    weights: w.weights as readonly (readonly number[])[],
    bias: w.bias,
    warmup: w.warmup_candles,
  };
}

const WEIGHTS = loadWeights(weightsJson);
const FEATURE_COUNT = 10;
const CLASS_COUNT = 3;

function validateParams(p: AiTrendParams): void {
  if (p.modelVersion !== WEIGHTS.version) {
    throw new Error(
      `AI trend: chi ho tro modelVersion "${WEIGHTS.version}" (nhan duoc ${p.modelVersion})`,
    );
  }
}

type AiTrendOut = {
  up: number | null;
  sideways: number | null;
  down: number | null;
  confidence: number | null;
};

/**
 * Lay 1 key tu output Record cua chi bao con. Output cua IndicatorState
 * la Record<string, number | null> nen truy cap key co the ra undefined
 * theo strict (noUncheckedIndexedAccess) — coi key thieu nhu null.
 */
function val(out: Record<string, number | null>, key: string): number | null {
  return out[key] ?? null;
}

const NULL_OUT: AiTrendOut = { up: null, sideways: null, down: null, confidence: null };

/** Dau ra cua cac chi bao con can cho 10 dac trung (docs/ai-model.md muc 1.1). */
interface SubOutputs {
  ema21: number | null;
  ema55: number | null;
  atr: number | null;
  rsi: number | null;
  adx: number | null;
  macdHist: number | null;
  bbUpper: number | null;
  bbLower: number | null;
  stochK: number | null;
  supertrendDir: number | null;
}

interface AiTrendSnapshot {
  /** So nen DA COMMIT. Nen hien tai (update hoac commit) la count + 1. */
  count: number;
  /** Gia dong cua 6 nen da commit gan nhat (de lay close[t-5]). */
  closeHist: number[];
  /** EMA21 cua 6 nen da commit gan nhat (khac null, de lay EMA21[t-5]). */
  ema21Hist: number[];
  last: AiTrendOut;
}

/**
 * Tinh 10 dac trung + softmax. `closeHist`/`ema21Hist` chi chua nen DA
 * COMMIT (nen hien tai chua vao lich su): phan tu [len-5] la gia tri
 * cua nen t-5. Tra toan null khi chua du warmup hoac thieu du lieu con.
 */
function compute(
  subs: SubOutputs,
  close: number,
  count: number,
  closeHist: number[],
  ema21Hist: number[],
): AiTrendOut {
  if (count + 1 < WEIGHTS.warmup) return { ...NULL_OUT };
  const { ema21, ema55, atr, rsi, adx, macdHist, bbUpper, bbLower, stochK, supertrendDir } = subs;
  if (
    ema21 === null ||
    ema55 === null ||
    atr === null ||
    atr === 0 ||
    rsi === null ||
    adx === null ||
    macdHist === null ||
    bbUpper === null ||
    bbLower === null ||
    bbUpper === bbLower ||
    stochK === null ||
    supertrendDir === null ||
    closeHist.length < 5 ||
    ema21Hist.length < 5
  ) {
    return { ...NULL_OUT };
  }
  const ema21Prev5 = ema21Hist[ema21Hist.length - 5] as number;
  const closePrev5 = closeHist[closeHist.length - 5] as number;
  const features: readonly number[] = [
    (ema21 - ema21Prev5) / (5 * atr),
    (close - ema55) / atr,
    (ema21 - ema55) / atr,
    (rsi - 50) / 50,
    adx / 100,
    macdHist / atr,
    (close - closePrev5) / atr,
    (2 * (close - bbLower)) / (bbUpper - bbLower) - 1,
    (stochK - 50) / 50,
    supertrendDir,
  ];
  // z-score bang mean/std cua tap train + softmax tuyen tinh.
  const logits: number[] = [];
  for (let k = 0; k < CLASS_COUNT; k++) {
    const row = WEIGHTS.weights[k] as readonly number[];
    const bias = WEIGHTS.bias[k] as number;
    let logit = bias;
    for (let i = 0; i < FEATURE_COUNT; i++) {
      const z =
        ((features[i] as number) - (WEIGHTS.mean[i] as number)) / (WEIGHTS.std[i] as number);
      logit += (row[i] as number) * z;
    }
    logits.push(logit);
  }
  const maxLogit = Math.max(...logits);
  const exps = logits.map((l) => Math.exp(l - maxLogit));
  const sum = exps.reduce((a, b) => a + b, 0);
  const up = (exps[0] as number) / sum;
  const sideways = (exps[1] as number) / sum;
  const down = (exps[2] as number) / sum;
  return { up, sideways, down, confidence: Math.max(up, sideways, down) };
}

export const aiTrendDef: IndicatorDef<AiTrendParams> = {
  id: "ai-trend",
  name: "AI dự báo xu hướng",
  placement: "pane",
  defaults: { modelVersion: "v1" },
  outputs: [
    { key: "up", type: "line" },
    { key: "sideways", type: "line" },
    { key: "down", type: "line" },
    { key: "confidence", type: "line" },
  ],
  warmup(p: AiTrendParams): number {
    validateParams(p);
    return WEIGHTS.warmup;
  },
  create(p: AiTrendParams): IndicatorState {
    validateParams(p);
    const cloud = emaCloudDef.create(emaCloudDef.defaults);
    const atr = atrDef.create(atrDef.defaults);
    const rsi = rsiDef.create(rsiDef.defaults);
    const macd = macdDef.create(macdDef.defaults);
    const adx = adxDef.create(adxDef.defaults);
    const bollinger = bollingerDef.create(bollingerDef.defaults);
    const stochastic = stochasticDef.create(stochasticDef.defaults);
    const supertrend = supertrendDef.create(supertrendDef.defaults);

    let state: AiTrendSnapshot = { count: 0, closeHist: [], ema21Hist: [], last: { ...NULL_OUT } };

    const subUpdate = (c: Candle): SubOutputs => {
      const cl = cloud.update(c);
      const bb = bollinger.update(c);
      return {
        ema21: val(cl, "fast"),
        ema55: val(cl, "slow"),
        atr: val(atr.update(c), "value"),
        rsi: val(rsi.update(c), "value"),
        adx: val(adx.update(c), "adx"),
        macdHist: val(macd.update(c), "histogram"),
        bbUpper: val(bb, "upper"),
        bbLower: val(bb, "lower"),
        stochK: val(stochastic.update(c), "k"),
        supertrendDir: val(supertrend.update(c), "dir"),
      };
    };
    const subCommit = (c: Candle): SubOutputs => {
      const cl = cloud.commit(c);
      // Chi goi commit MOI chi bao con DUNG MOT LAN cho moi nen:
      // commit lam thay doi state, goi 2 lan se day chi bao lech 1 nen.
      const bb = bollinger.commit(c);
      return {
        ema21: val(cl, "fast"),
        ema55: val(cl, "slow"),
        atr: val(atr.commit(c), "value"),
        rsi: val(rsi.commit(c), "value"),
        adx: val(adx.commit(c), "adx"),
        macdHist: val(macd.commit(c), "histogram"),
        bbUpper: val(bb, "upper"),
        bbLower: val(bb, "lower"),
        stochK: val(stochastic.commit(c), "k"),
        supertrendDir: val(supertrend.commit(c), "dir"),
      };
    };

    return {
      update(c: Candle): AiTrendOut {
        if (c.missing === true) return { ...state.last };
        return compute(subUpdate(c), c.c, state.count, state.closeHist, state.ema21Hist);
      },
      commit(c: Candle): AiTrendOut {
        if (c.missing === true) return { ...state.last };
        const subs = subCommit(c);
        const out = compute(subs, c.c, state.count, state.closeHist, state.ema21Hist);
        const closeHist =
          state.closeHist.length >= 6
            ? [...state.closeHist.slice(1), c.c]
            : [...state.closeHist, c.c];
        const ema21Hist =
          subs.ema21 === null
            ? state.ema21Hist
            : state.ema21Hist.length >= 6
              ? [...state.ema21Hist.slice(1), subs.ema21]
              : [...state.ema21Hist, subs.ema21];
        state = { count: state.count + 1, closeHist, ema21Hist, last: out };
        return out;
      },
    };
  },
};
