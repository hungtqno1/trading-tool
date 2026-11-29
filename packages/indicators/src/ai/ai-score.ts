import type { Candle, IndicatorDef, IndicatorState } from "@goldpulse/core";
import { adxDef } from "../adx.js";
import { bollingerDef } from "../bollinger.js";
import { emaCloudDef } from "../ema-cloud.js";
import { emaDef } from "../ema.js";
import { macdDef } from "../macd.js";
import { pivotDef } from "../pivot.js";
import { psarDef } from "../psar.js";
import { rsiDef } from "../rsi.js";
import { smaDef } from "../sma.js";
import { stochasticDef } from "../stochastic.js";
import { supertrendDef } from "../supertrend.js";
import { vwapDef } from "../vwap.js";
import weightsJson from "./weights-v1.json";

/**
 * AI cham diem tin hieu (`ai-score`) — docs/ai-model.md muc 2, ADR-0008
 * quyet dinh 6.
 *
 * KHONG hoc may: gop co trong so 12/15 chi bao chuan theo luat dat tay
 * (bang muc 2.1), score = 50 + 50*S, confidence = |S| voi
 * S = Σ(wᵢ·sᵢ)/Σwᵢ. Do tin cay o day la DO DONG THUAN cua cac chi bao,
 * KHONG phai xac suat dung — conf = 1 khi ca 12 chi bao cung huong,
 * conf = 0 khi chung triet tieu nhau. Moi dau ra gan nhan "Khong phai
 * khuyen nghi dau tu" o tang hien thi (GĐ3).
 *
 * Chi bao con thieu du lieu (null) thi trong so cua no LOAI khoi ca tu
 * so va mau so (chuan hoa lai tren cac chi bao con lai) — khong thay 0
 * cho tin hieu thieu (thay 0 se keo score ve 50 mot cach gia tao).
 *
 * KHONG dung (ghi ro ly do, docs/ai-model.md muc 2.1):
 * - liquidity (swing high/low): muc swing la ho tro/khang cu, khong
 *   mang huong — gia quet swing high co the la tiep dien hoac dao
 *   chieu, khong the gan dau +1/-1 ma khong them gia dinh.
 * - order-block: hop OB la vung gia, khong phai huong; gia nam trong
 *   hay ngoai hop khong cho tin hieu huong neu khong kem ngu canh.
 *
 * Market-context KHONG dung o v1 (ADR-0008 quyet dinh 5): khong co
 * phuong thuc setEventContext o day.
 */

export interface AiScoreParams {
  /** Phien ban mo hinh AI (chung voi ai-trend); chi "v1" duoc ho tro. */
  modelVersion: string;
}

/** Warmup = 55 nen (diem day du 12 chi bao, do EMA Cloud slow). */
const WARMUP = 55;

function validateParams(p: AiScoreParams): void {
  const version = (weightsJson as { version?: unknown }).version;
  if (p.modelVersion !== version) {
    throw new Error(
      `AI score: chi ho tro modelVersion "${String(version)}" (nhan duoc ${p.modelVersion})`,
    );
  }
}

function clip(x: number): number {
  return Math.max(-1, Math.min(1, x));
}

type AiScoreOut = { score: number | null; confidence: number | null };

/**
 * Lay 1 key tu output Record cua chi bao con (thieu key -> null,
 * xem ghi chu tuong tu trong ai-trend.ts).
 */
function val(out: Record<string, number | null>, key: string): number | null {
  return out[key] ?? null;
}

const NULL_OUT: AiScoreOut = { score: null, confidence: null };

/** Luat chuyen tung chi bao chuan thanh tin hieu huong sᵢ ∈ [-1, +1]. */
interface ScoredSignal {
  /** Trong so wᵢ (tong 16,0 khi du 12 chi bao). */
  weight: number;
  /** null = chi bao con chua co du lieu -> loai trong so khoi ca tu va mau. */
  signal: number | null;
}

function compute(
  close: number,
  s: {
    ema: number | null;
    cloudFast: number | null;
    cloudSlow: number | null;
    supertrendDir: number | null;
    macdHist: number | null;
    rsi: number | null;
    adx: number | null;
    plusDi: number | null;
    minusDi: number | null;
    stochK: number | null;
    bbUpper: number | null;
    bbMiddle: number | null;
    bbLower: number | null;
    psar: number | null;
    vwap: number | null;
    sma: number | null;
    pivotP: number | null;
  },
): AiScoreOut {
  const signals: ScoredSignal[] = [
    // 1. EMA21: +1 neu close > EMA21, -1 neu nguoc lai.
    { weight: 1.0, signal: s.ema === null ? null : close > s.ema ? 1 : -1 },
    // 2. EMA Cloud: +1 neu fast > slow, -1 neu nguoc lai.
    {
      weight: 2.0,
      signal:
        s.cloudFast === null || s.cloudSlow === null ? null : s.cloudFast > s.cloudSlow ? 1 : -1,
    },
    // 3. SuperTrend: dir (+1 / -1).
    { weight: 2.0, signal: s.supertrendDir },
    // 4. MACD: +1 neu histogram > 0, -1 neu nguoc lai.
    { weight: 2.0, signal: s.macdHist === null ? null : s.macdHist > 0 ? 1 : -1 },
    // 5. RSI: clip((RSI14 - 50) / 25) — lien tuc, khong nhi phan.
    { weight: 1.5, signal: s.rsi === null ? null : clip((s.rsi - 50) / 25) },
    // 6. ADX: sign(+DI - -DI) * (ADX / 100) — huong lay tu DI, do lon
    // nhan voi ADX: xu huong yeu thi tin hieu yeu theo (loc nhieu chinh).
    {
      weight: 2.0,
      signal:
        s.adx === null || s.plusDi === null || s.minusDi === null
          ? null
          : (s.plusDi > s.minusDi ? 1 : s.plusDi < s.minusDi ? -1 : 0) * (s.adx / 100),
    },
    // 7. Stochastic: clip((%K - 50) / 25).
    { weight: 1.0, signal: s.stochK === null ? null : clip((s.stochK - 50) / 25) },
    // 8. Bollinger: clip((close - middle) / ((upper - lower) / 2)) — doc
    // theo huong xu huong (gia tren middle = tang), khong doc nguoc
    // mean-reversion. upper == lower (bien do 0) thi coi nhu thieu du lieu.
    {
      weight: 1.0,
      signal:
        s.bbUpper === null || s.bbMiddle === null || s.bbLower === null || s.bbUpper === s.bbLower
          ? null
          : clip((close - s.bbMiddle) / ((s.bbUpper - s.bbLower) / 2)),
    },
    // 9. PSAR: +1 neu close > PSAR, -1 neu nguoc lai.
    { weight: 1.5, signal: s.psar === null ? null : close > s.psar ? 1 : -1 },
    // 10. VWAP: +1 neu close > VWAP, -1 neu nguoc lai.
    { weight: 1.0, signal: s.vwap === null ? null : close > s.vwap ? 1 : -1 },
    // 11. SMA20: +1 neu close > SMA20, -1 neu nguoc lai (trong so toi
    // thieu vi trung lap gan hoan toan voi EMA21).
    { weight: 0.5, signal: s.sma === null ? null : close > s.sma ? 1 : -1 },
    // 12. Pivot: +1 neu close > P, -1 neu nguoc lai.
    { weight: 0.5, signal: s.pivotP === null ? null : close > s.pivotP ? 1 : -1 },
  ];
  let weightedSum = 0;
  let weightSum = 0;
  for (const { weight, signal } of signals) {
    if (signal === null) continue;
    weightedSum += weight * signal;
    weightSum += weight;
  }
  if (weightSum === 0) return { ...NULL_OUT };
  const merged = weightedSum / weightSum;
  return { score: 50 + 50 * merged, confidence: Math.abs(merged) };
}

export const aiScoreDef: IndicatorDef<AiScoreParams> = {
  id: "ai-score",
  name: "AI chấm điểm tín hiệu",
  placement: "pane",
  defaults: { modelVersion: "v1" },
  outputs: [
    { key: "score", type: "line" },
    { key: "confidence", type: "line" },
  ],
  warmup(p: AiScoreParams): number {
    validateParams(p);
    return WARMUP;
  },
  create(p: AiScoreParams): IndicatorState {
    validateParams(p);
    const ema = emaDef.create(emaDef.defaults);
    const cloud = emaCloudDef.create(emaCloudDef.defaults);
    const supertrend = supertrendDef.create(supertrendDef.defaults);
    const macd = macdDef.create(macdDef.defaults);
    const rsi = rsiDef.create(rsiDef.defaults);
    const adx = adxDef.create(adxDef.defaults);
    const stochastic = stochasticDef.create(stochasticDef.defaults);
    const bollinger = bollingerDef.create(bollingerDef.defaults);
    const psar = psarDef.create(psarDef.defaults);
    const vwap = vwapDef.create(vwapDef.defaults);
    const sma = smaDef.create(smaDef.defaults);
    const pivot = pivotDef.create(pivotDef.defaults);

    let count = 0;
    let last: AiScoreOut = { ...NULL_OUT };

    const subUpdate = (c: Candle) => {
      const cl = cloud.update(c);
      const adxOut = adx.update(c);
      const bb = bollinger.update(c);
      return {
        ema: val(ema.update(c), "value"),
        cloudFast: val(cl, "fast"),
        cloudSlow: val(cl, "slow"),
        supertrendDir: val(supertrend.update(c), "dir"),
        macdHist: val(macd.update(c), "histogram"),
        rsi: val(rsi.update(c), "value"),
        adx: val(adxOut, "adx"),
        plusDi: val(adxOut, "plusDi"),
        minusDi: val(adxOut, "minusDi"),
        stochK: val(stochastic.update(c), "k"),
        bbUpper: val(bb, "upper"),
        bbMiddle: val(bb, "middle"),
        bbLower: val(bb, "lower"),
        psar: val(psar.update(c), "value"),
        vwap: val(vwap.update(c), "value"),
        sma: val(sma.update(c), "value"),
        pivotP: val(pivot.update(c), "p"),
      };
    };
    const subCommit = (c: Candle) => {
      const cl = cloud.commit(c);
      const adxOut = adx.commit(c);
      const bb = bollinger.commit(c);
      return {
        ema: val(ema.commit(c), "value"),
        cloudFast: val(cl, "fast"),
        cloudSlow: val(cl, "slow"),
        supertrendDir: val(supertrend.commit(c), "dir"),
        macdHist: val(macd.commit(c), "histogram"),
        rsi: val(rsi.commit(c), "value"),
        adx: val(adxOut, "adx"),
        plusDi: val(adxOut, "plusDi"),
        minusDi: val(adxOut, "minusDi"),
        stochK: val(stochastic.commit(c), "k"),
        bbUpper: val(bb, "upper"),
        bbMiddle: val(bb, "middle"),
        bbLower: val(bb, "lower"),
        psar: val(psar.commit(c), "value"),
        vwap: val(vwap.commit(c), "value"),
        sma: val(sma.commit(c), "value"),
        pivotP: val(pivot.commit(c), "p"),
      };
    };

    return {
      update(c: Candle): AiScoreOut {
        if (c.missing === true) return { ...last };
        if (count + 1 < WARMUP) return { ...NULL_OUT };
        return compute(c.c, subUpdate(c));
      },
      commit(c: Candle): AiScoreOut {
        if (c.missing === true) return { ...last };
        if (count + 1 < WARMUP) {
          // Van cho cac chi bao con chay de du lieu san sang khi het
          // warmup, nhung chua tra diem (theo quyet dinh warmup = 55).
          subCommit(c);
          count += 1;
          return { ...NULL_OUT };
        }
        const out = compute(c.c, subCommit(c));
        count += 1;
        last = out;
        return out;
      },
    };
  },
};
