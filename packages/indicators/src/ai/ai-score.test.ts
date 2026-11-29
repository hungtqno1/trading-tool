import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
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
import { aiScoreDef } from "./ai-score.js";

const BASE = Date.UTC(2026, 10, 27);

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomWalkCandles(n: number, seed: number, startTs = BASE): Candle[] {
  const rand = mulberry32(seed);
  const out: Candle[] = [];
  let prev = 3669;
  for (let i = 0; i < n; i++) {
    const close = prev + (rand() - 0.5) * 2;
    const open = prev;
    const high = Math.max(open, close) + rand() * 0.5;
    const low = Math.min(open, close) - rand() * 0.5;
    out.push({
      ts: startTs + i * 60_000,
      o: open,
      h: high,
      l: low,
      c: close,
      v: 10 + rand() * 40,
      closed: true,
    });
    prev = close;
  }
  return out;
}

function clip(x: number): number {
  return Math.max(-1, Math.min(1, x));
}

/**
 * Tinh lai score doc lap trong test tu 12 chi bao chuan chay rieng
 * (khong dung code cua ai-score): kiem tra ca luat gop lan viec chuan
 * hoa lai khi mot chi bao con thieu du lieu.
 */
function expectedScore(candles: Candle[]): { score: number | null; confidence: number | null }[] {
  const ema = emaDef.create(emaDef.defaults);
  const cloud = emaCloudDef.create(emaCloudDef.defaults);
  const st = supertrendDef.create(supertrendDef.defaults);
  const macd = macdDef.create(macdDef.defaults);
  const rsi = rsiDef.create(rsiDef.defaults);
  const adx = adxDef.create(adxDef.defaults);
  const stoch = stochasticDef.create(stochasticDef.defaults);
  const bb = bollingerDef.create(bollingerDef.defaults);
  const psar = psarDef.create(psarDef.defaults);
  const vwap = vwapDef.create(vwapDef.defaults);
  const sma = smaDef.create(smaDef.defaults);
  const pivot = pivotDef.create(pivotDef.defaults);
  return candles.map((c, i) => {
    // Output cua IndicatorState la Record: truy cap key co the ra
    // undefined theo strict — ep ve null ngay khi trich xuat.
    const emaV = ema.commit(c).value ?? null;
    const cl = cloud.commit(c);
    const cloudFast = cl.fast ?? null;
    const cloudSlow = cl.slow ?? null;
    const stDir = st.commit(c).dir ?? null;
    const macdHist = macd.commit(c).histogram ?? null;
    const rsiV = rsi.commit(c).value ?? null;
    const a = adx.commit(c);
    const adxV = a.adx ?? null;
    const plusDi = a.plusDi ?? null;
    const minusDi = a.minusDi ?? null;
    const stochK = stoch.commit(c).k ?? null;
    const b = bb.commit(c);
    const bbUpper = b.upper ?? null;
    const bbMiddle = b.middle ?? null;
    const bbLower = b.lower ?? null;
    const psarV = psar.commit(c).value ?? null;
    const vwapV = vwap.commit(c).value ?? null;
    const smaV = sma.commit(c).value ?? null;
    const pivotP = pivot.commit(c).p ?? null;
    if (i + 1 < 55) return { score: null, confidence: null };
    const close = c.c;
    const rules: { w: number; s: number | null }[] = [
      { w: 1.0, s: emaV === null ? null : close > emaV ? 1 : -1 },
      {
        w: 2.0,
        s: cloudFast === null || cloudSlow === null ? null : cloudFast > cloudSlow ? 1 : -1,
      },
      { w: 2.0, s: stDir },
      { w: 2.0, s: macdHist === null ? null : macdHist > 0 ? 1 : -1 },
      { w: 1.5, s: rsiV === null ? null : clip((rsiV - 50) / 25) },
      {
        w: 2.0,
        s:
          adxV === null || plusDi === null || minusDi === null
            ? null
            : (plusDi > minusDi ? 1 : plusDi < minusDi ? -1 : 0) * (adxV / 100),
      },
      { w: 1.0, s: stochK === null ? null : clip((stochK - 50) / 25) },
      {
        w: 1.0,
        s:
          bbUpper === null || bbMiddle === null || bbLower === null || bbUpper === bbLower
            ? null
            : clip((close - bbMiddle) / ((bbUpper - bbLower) / 2)),
      },
      { w: 1.5, s: psarV === null ? null : close > psarV ? 1 : -1 },
      { w: 1.0, s: vwapV === null ? null : close > vwapV ? 1 : -1 },
      { w: 0.5, s: smaV === null ? null : close > smaV ? 1 : -1 },
      { w: 0.5, s: pivotP === null ? null : close > pivotP ? 1 : -1 },
    ];
    let num = 0;
    let den = 0;
    for (const { w, s: sig } of rules) {
      if (sig === null) continue;
      num += w * sig;
      den += w;
    }
    if (den === 0) return { score: null, confidence: null };
    const merged = num / den;
    return { score: 50 + 50 * merged, confidence: Math.abs(merged) };
  });
}

describe("ai-score — AI chấm điểm tín hiệu", () => {
  it("warmup 55: toan null truoc nen 55, khac null tu nen 55", () => {
    expect(aiScoreDef.warmup(aiScoreDef.defaults)).toBe(55);
    const candles = randomWalkCandles(60, 20261127);
    const st = aiScoreDef.create(aiScoreDef.defaults);
    const outs = candles.map((c) => st.commit(c));
    for (let i = 0; i < 54; i++) {
      expect(outs[i]).toEqual({ score: null, confidence: null });
    }
    expect(outs[54]?.score).not.toBeNull();
    expect(outs[54]?.confidence).not.toBeNull();
  });

  it("score trong [0,100], confidence trong [0,1]; confidence = |score-50|/50", () => {
    const candles = randomWalkCandles(200, 20261127);
    const st = aiScoreDef.create(aiScoreDef.defaults);
    for (const c of candles) {
      const out = st.commit(c);
      if (out.score === null) continue;
      expect(out.score).toBeGreaterThanOrEqual(0);
      expect(out.score).toBeLessThanOrEqual(100);
      expect(out.confidence).toBeGreaterThanOrEqual(0);
      expect(out.confidence).toBeLessThanOrEqual(1);
      // Confidence la do dong thuan |S|, khong phai xac suat:
      // score = 50 + 50*S, confidence = |S|.
      expect(out.confidence).toBeCloseTo(Math.abs((out.score as number) - 50) / 50, 12);
    }
  });

  it("khop tinh lai doc lap tu 12 chi bao chuan (ca khi pivot null ngay 1)", () => {
    // Chi trong 1 ngay UTC (bat dau 23:00 -> vuot nua dem o nen 61):
    // pivot null trong ngay 1, co tu nen 61 — kiem tra chuan hoa lai
    // trong so khi thieu pivot (mau so 15,5 thay vi 16,0).
    const startTs = Date.UTC(2026, 10, 27, 23, 0, 0);
    const candles = randomWalkCandles(120, 20261127, startTs);
    const st = aiScoreDef.create(aiScoreDef.defaults);
    const got = candles.map((c) => st.commit(c));
    const want = expectedScore(candles);
    // Ngay 1: pivot null -> score o nen 55..60 tinh tren 11 chi bao.
    const pivot = pivotDef.create(pivotDef.defaults);
    const pivotOuts = candles.map((c) => pivot.commit(c));
    expect(pivotOuts[54]?.p).toBeNull();
    expect(pivotOuts[60]?.p).not.toBeNull();
    for (let i = 0; i < candles.length; i++) {
      expect(got[i]?.score).toBeCloseTo(want[i]?.score as number, 9);
      expect(got[i]?.confidence).toBeCloseTo(want[i]?.confidence as number, 9);
    }
  });

  it("TC-03: update nhieu bien the roi commit = commit truc tiep; nen missing bo qua", () => {
    const candles = randomWalkCandles(120, 20261127);
    const a = aiScoreDef.create(aiScoreDef.defaults);
    const expected = candles.map((c) => a.commit(c));
    const b = aiScoreDef.create(aiScoreDef.defaults);
    for (let i = 0; i < 50; i++) b.commit(candles[i] as Candle);
    const running = candles[50] as Candle;
    for (const dc of [-5, -1, 0.5, 3, 10]) {
      b.update({ ...running, c: running.c + dc, h: running.h + dc, l: running.l + dc });
    }
    expect(b.commit(running)).toEqual(expected[50]);
    for (let i = 51; i < candles.length; i++) {
      expect(b.commit(candles[i] as Candle)).toEqual(expected[i]);
    }
    const cState = aiScoreDef.create(aiScoreDef.defaults);
    for (let i = 0; i < 100; i++) cState.commit(candles[i] as Candle);
    const missing: Candle = {
      ts: BASE + 200 * 60_000,
      o: 99999,
      h: 99999,
      l: 1,
      c: 1,
      v: 0,
      closed: true,
      missing: true,
    };
    expect(cState.commit(missing)).toEqual(expected[99]);
    expect(cState.update(missing)).toEqual(expected[99]);
    for (let i = 100; i < candles.length; i++) {
      expect(cState.commit(candles[i] as Candle)).toEqual(expected[i]);
    }
  });

  it("xac dinh: hai state doc lap tren cung chuoi nen cho output giong het", () => {
    const candles = randomWalkCandles(120, 20261127);
    const a = aiScoreDef.create(aiScoreDef.defaults);
    const b = aiScoreDef.create(aiScoreDef.defaults);
    for (const c of candles) {
      expect(a.commit(c)).toEqual(b.commit(c));
    }
  });

  it("validate tham so: chi chap nhan modelVersion v1", () => {
    expect(() => aiScoreDef.create({ modelVersion: "v2" })).toThrow(/modelVersion/);
    expect(() => aiScoreDef.warmup({ modelVersion: "v2" })).toThrow(/modelVersion/);
  });
});
