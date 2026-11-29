import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { aiScoreDef } from "./ai/ai-score.js";
import { aiTrendDef } from "./ai/ai-trend.js";

/**
 * Doi chieu suy luan TypeScript voi Python doc lap — 2 chi bao AI.
 *
 * Gia tri ky vong: fixtures/reference/expected_ai_btcusdt.json, sinh boi
 * scripts/gen_ai_expected.py tu module tham chieu fixtures/reference/
 * reference.py + weights-v1.json tren nen M1 BTCUSDT THAT
 * (fixtures/btcusdt_m1_30d.csv, 43.666 nen).
 *
 * Doan doi chieu: 200 nen dau tap held-out (chi so 0-based 34932..35131,
 * 2026-11-23 06:12 -> 09:31 UTC) + nen cuoi 43665 (2026-11-29 07:45 UTC,
 * vi du tinh tay docs/ai-model.md muc 2.3: score 28,31 / confidence
 * 0,4338). Sai so tuyet doi toi da <= 1e-6 cho moi output.
 */

const TOLERANCE = 1e-6;

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const FIXTURE_CSV = join(REPO_ROOT, "fixtures", "btcusdt_m1_30d.csv");
const EXPECTED_JSON = join(REPO_ROOT, "fixtures", "reference", "expected_ai_btcusdt.json");

interface ExpectedFile {
  meta: {
    candles: number;
    window: { start_index_0based: number; length: number };
    hand_check_index_0based: number;
  };
  "ai-trend": Record<string, [number, number, number]>;
  "ai-score": Record<string, [number, number]>;
}

function loadCandles(): Candle[] {
  const text = readFileSync(FIXTURE_CSV, "utf-8");
  const lines = text.trim().split("\n");
  const candles: Candle[] = [];
  for (const line of lines.slice(1)) {
    const [ts, o, h, l, c, v] = line.split(",");
    candles.push({
      ts: Number(ts),
      o: Number(o),
      h: Number(h),
      l: Number(l),
      c: Number(c),
      v: Number(v),
      closed: true,
    });
  }
  return candles;
}

function loadExpected(): ExpectedFile {
  return JSON.parse(readFileSync(EXPECTED_JSON, "utf-8")) as ExpectedFile;
}

const CANDLES = loadCandles();
const EXPECTED = loadExpected();
const TREND_KEYS = ["up", "sideways", "down", "confidence"] as const;
const SCORE_KEYS = ["score", "confidence"] as const;

describe("Doi chieu TS–Python — 2 chi bao AI tren nen BTCUSDT that", () => {
  it("fixture va file ky vong khop nhau", () => {
    expect(CANDLES).toHaveLength(43666);
    expect(EXPECTED.meta.candles).toBe(43666);
    expect(EXPECTED.meta.window).toEqual({
      start_index_0based: 34932,
      length: 200,
      note: "200 nen dau tap held-out (2026-11-23 06:12 -> 09:31 UTC)",
    });
    expect(EXPECTED.meta.hand_check_index_0based).toBe(43665);
  });

  it("ai-trend: xac suat (up/sideways/down) + confidence, sai so <= 1e-6", () => {
    const state = aiTrendDef.create(aiTrendDef.defaults);
    const maxDiff: Record<string, number> = { up: 0, sideways: 0, down: 0, confidence: 0 };
    let checked = 0;
    for (let i = 0; i < CANDLES.length; i++) {
      const out = state.commit(CANDLES[i] as Candle);
      const expected = EXPECTED["ai-trend"][String(i)];
      if (expected === undefined) continue;
      checked += 1;
      const confidence = Math.max(expected[0], expected[1], expected[2]);
      const values: Record<(typeof TREND_KEYS)[number], number> = {
        up: expected[0],
        sideways: expected[1],
        down: expected[2],
        confidence,
      };
      for (const key of TREND_KEYS) {
        const got = out[key];
        expect(got).not.toBeNull();
        const diff = Math.abs((got as number) - values[key]);
        if (diff > (maxDiff[key] as number)) maxDiff[key] = diff;
        expect(diff).toBeLessThanOrEqual(TOLERANCE);
      }
      // Tong 3 xac suat = 1 (dung sai 1e-9).
      expect((out.up as number) + (out.sideways as number) + (out.down as number)).toBeCloseTo(
        1,
        9,
      );
    }
    expect(checked).toBe(201);
    console.warn(`[ai-reference] ai-trend maxDiff: ${JSON.stringify(maxDiff)}`);
  });

  it("ai-score: score + confidence, sai so <= 1e-6", () => {
    const state = aiScoreDef.create(aiScoreDef.defaults);
    const maxDiff: Record<string, number> = { score: 0, confidence: 0 };
    let checked = 0;
    for (let i = 0; i < CANDLES.length; i++) {
      const out = state.commit(CANDLES[i] as Candle);
      const expected = EXPECTED["ai-score"][String(i)];
      if (expected === undefined) continue;
      checked += 1;
      const values: Record<(typeof SCORE_KEYS)[number], number> = {
        score: expected[0],
        confidence: expected[1],
      };
      for (const key of SCORE_KEYS) {
        const got = out[key];
        expect(got).not.toBeNull();
        const diff = Math.abs((got as number) - values[key]);
        if (diff > (maxDiff[key] as number)) maxDiff[key] = diff;
        expect(diff).toBeLessThanOrEqual(TOLERANCE);
      }
    }
    expect(checked).toBe(201);
    console.warn(`[ai-reference] ai-score maxDiff: ${JSON.stringify(maxDiff)}`);
  });

  it("nen cuoi khop vi du tinh tay trong tai lieu (score 28,31 / confidence 0,4338)", () => {
    const trend = aiTrendDef.create(aiTrendDef.defaults);
    const score = aiScoreDef.create(aiScoreDef.defaults);
    let lastTrend: Record<string, number | null> = {
      up: null,
      sideways: null,
      down: null,
      confidence: null,
    };
    let lastScore: Record<string, number | null> = { score: null, confidence: null };
    for (const c of CANDLES) {
      lastTrend = trend.commit(c);
      lastScore = score.commit(c);
    }
    // So tay trong tai lieu lam tron 2 chu so thap phan: dung sai 0,01.
    expect(lastScore.score).toBeCloseTo(28.31, 2);
    expect(lastScore.confidence).toBeCloseTo(0.4338, 4);
    // Xac suat ai-trend tai cung nen (tu Python): 0,3930 / 0,2230 / 0,3841.
    expect(lastTrend.up).toBeCloseTo(0.39296, 5);
    expect(lastTrend.sideways).toBeCloseTo(0.22298, 5);
    expect(lastTrend.down).toBeCloseTo(0.38406, 5);
  });
});
