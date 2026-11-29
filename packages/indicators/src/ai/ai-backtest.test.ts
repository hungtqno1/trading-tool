import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import {
  argmaxClass,
  classifyLabel,
  HELDOUT_START_INDEX,
  HORIZON_H,
  runHeldOutBacktest,
  type BacktestReport,
} from "./eval.js";

/**
 * Backtest ngoai mau (out-of-sample) — 2 chi bao AI tren nen BTCUSDT M1
 * that (fixtures/btcusdt_m1_30d.csv, 43.666 nen).
 *
 * Test nay KHONG phai cho phep "chinh mo hinh cho dep so": no chi doi
 * chieu bao cao JSON da luu (fixtures/reference/ai_backtest_heldout.json)
 * voi lan chay lai tu code — bao cao khong duoc lech khoi code.
 *
 * Sinh / cap nhat lai JSON (chi chay khi co thay doi co y o harness,
 * KHONG phai de "sua so cho dep"):
 *   UPDATE_AI_BACKTEST_REPORT=1 ./node_modules/.bin/vitest run src/ai/ai-backtest.test.ts
 * Sau do chay lai khong co bien moi truong de kiem tra khop.
 *
 * Dung sai doi chieu: so dem nguyen khop tuyet doi (1e-9 ~ bang nhau),
 * so thuc |le chenh| <= 1e-6.
 */

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const FIXTURE_CSV = join(REPO_ROOT, "fixtures", "btcusdt_m1_30d.csv");
const REPORT_JSON = join(REPO_ROOT, "fixtures", "reference", "ai_backtest_heldout.json");

const FLOAT_TOL = 1e-6;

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

function loadReport(): BacktestReport {
  if (!existsSync(REPORT_JSON)) {
    throw new Error(
      `Thieu file bao cao ${REPORT_JSON} — chay lan dau voi ` +
        `UPDATE_AI_BACKTEST_REPORT=1 de sinh file, roi chay lai de kiem tra khop.`,
    );
  }
  return JSON.parse(readFileSync(REPORT_JSON, "utf-8")) as BacktestReport;
}

/** So sanh de quy: so nguyen khop tuyet doi, so thuc dung sai 1e-6. */
function expectReportClose(actual: unknown, expected: unknown, path = "$"): void {
  if (typeof actual === "number" && typeof expected === "number") {
    if (Number.isInteger(actual) && Number.isInteger(expected)) {
      expect(actual, path).toBe(expected);
    } else {
      expect(Math.abs(actual - expected), path).toBeLessThanOrEqual(FLOAT_TOL);
    }
    return;
  }
  if (Array.isArray(actual) && Array.isArray(expected)) {
    expect(actual.length, `${path}.length`).toBe(expected.length);
    for (let i = 0; i < actual.length; i++) {
      expectReportClose(actual[i], expected[i], `${path}[${i}]`);
    }
    return;
  }
  if (
    actual !== null &&
    expected !== null &&
    typeof actual === "object" &&
    typeof expected === "object"
  ) {
    const aKeys = Object.keys(actual).sort();
    const eKeys = Object.keys(expected).sort();
    expect(aKeys, `${path} keys`).toEqual(eKeys);
    for (const key of aKeys) {
      expectReportClose(
        (actual as Record<string, unknown>)[key],
        (expected as Record<string, unknown>)[key],
        `${path}.${key}`,
      );
    }
    return;
  }
  expect(actual, path).toBe(expected);
}

const CANDLES = loadCandles();

describe("Backtest ngoai mau — 2 chi bao AI (BTCUSDT M1, held-out 23-29/11/2026)", () => {
  it("fixture: 43.666 nen, ranh gioi held-out dung nen 34932 (2026-11-23 06:12 UTC)", () => {
    expect(CANDLES).toHaveLength(43666);
    const boundary = CANDLES[HELDOUT_START_INDEX] as Candle;
    expect(boundary.ts).toBe(Date.UTC(2026, 10, 23, 6, 12));
    const prev = CANDLES[HELDOUT_START_INDEX - 1] as Candle;
    expect(prev.ts).toBe(Date.UTC(2026, 10, 23, 6, 11));
    const last = CANDLES[CANDLES.length - 1] as Candle;
    expect(last.ts).toBe(Date.UTC(2026, 10, 29, 7, 45));
    expect(last.c).toBeCloseTo(59512.02, 2);
    // Khong khoang trong: moi nen cach nhau dung 1 phut.
    for (let i = 1; i < CANDLES.length; i++) {
      expect((CANDLES[i] as Candle).ts - (CANDLES[i - 1] as Candle).ts).toBe(60_000);
    }
  });

  it("ham nhan / argmax: nguong ±0,5 ATR va uu tien hoa", () => {
    expect(classifyLabel(0.51)).toBe(0);
    expect(classifyLabel(0.5)).toBe(1);
    expect(classifyLabel(-0.5)).toBe(1);
    expect(classifyLabel(-0.51)).toBe(2);
    expect(classifyLabel(0)).toBe(1);
    expect(argmaxClass(0.5, 0.3, 0.2)).toBe(0);
    expect(argmaxClass(0.2, 0.5, 0.3)).toBe(1);
    expect(argmaxClass(0.2, 0.3, 0.5)).toBe(2);
    expect(argmaxClass(0.4, 0.4, 0.2)).toBe(0);
  });

  it("du lieu qua ngan thi bao loi thay vi tra bao cao sai", () => {
    expect(() => runHeldOutBacktest(CANDLES.slice(0, 100))).toThrow(/it nhat/);
  });

  it("bao cao JSON khop lan chay lai (so dem tuyet doi, so thuc <= 1e-6)", () => {
    const { samples, report } = runHeldOutBacktest(CANDLES);
    // 8.729 mau: chi so 34932..43660 (tru 5 nen cuoi khong co nhan).
    expect(samples).toHaveLength(8729);
    expect((samples[0] as { index: number }).index).toBe(34932);
    expect((samples[samples.length - 1] as { index: number }).index).toBe(43660);
    expect(report.meta.samplesEvaluated).toBe(8729);
    expect(report.meta.heldoutStartUtc).toBe("2026-11-23T06:12:00Z");
    expect(report.meta.heldoutEndUtc).toBe("2026-11-29T07:40:00Z");

    if (process.env.UPDATE_AI_BACKTEST_REPORT === "1") {
      writeFileSync(REPORT_JSON, `${JSON.stringify(report, null, 2)}\n`, "utf-8");
      console.warn(`[ai-backtest] da ghi lai ${REPORT_JSON}`);
    }
    const saved = loadReport();
    expectReportClose(report, saved);
  });

  it("xac dinh: chay 2 lan cho cung ket qua (deep equal)", () => {
    const first = runHeldOutBacktest(CANDLES);
    const second = runHeldOutBacktest(CANDLES);
    expect(second.report).toEqual(first.report);
    expect(second.samples).toEqual(first.samples);
  }, 30_000);

  it("khong nhin truoc tuong lai: cat du lieu o nen 36000, mau chung khong doi", () => {
    const full = runHeldOutBacktest(CANDLES);
    const truncated = runHeldOutBacktest(CANDLES.slice(0, 36000));
    // Mau chung: chi so 34932..35994 (35995 = 36000 - 5, nen cuoi co nhan).
    const commonFull = full.samples.filter((s) => s.index < 36000 - HORIZON_H);
    expect(truncated.samples).toHaveLength(commonFull.length);
    expect(truncated.samples).toEqual(commonFull);
  });

  it("nen cuoi khop vi du tinh tay trong tai lieu (score 28,31 / confidence 0,4338)", () => {
    const { report } = runHeldOutBacktest(CANDLES);
    const check = report.lastCandleCheck;
    expect(check.index).toBe(43665);
    expect(check.tsUtc).toBe("2026-11-29T07:45:00Z");
    expect(check.close).toBeCloseTo(59512.02, 2);
    // So tay trong tai lieu lam tron 2 chu so thap phan: dung sai 0,01.
    expect(check.score).toBeCloseTo(28.31, 2);
    expect(check.scoreConfidence).toBeCloseTo(0.4338, 4);
    // Xac suat ai-trend tai cung nen (tu Python, sai so <= 1e-6 trong
    // ai-reference.test.ts): 0,3930 / 0,2230 / 0,3841.
    expect(check.pUp).toBeCloseTo(0.39296, 5);
    expect(check.pSideways).toBeCloseTo(0.22298, 5);
    expect(check.pDown).toBeCloseTo(0.38406, 5);
  });

  it("bat bien bao cao: tong confusion matrix = so mau, bin hieu chuan + nhom score du so mau", () => {
    const { samples, report } = runHeldOutBacktest(CANDLES);
    const t = report.aiTrend;
    const cmSum = t.confusionMatrix.flat().reduce((a, b) => a + b, 0);
    expect(cmSum).toBe(t.samples);
    const predSum = t.predictedCounts.reduce((a, b) => a + b, 0);
    expect(predSum).toBe(t.samples);
    const trueSum = t.trueCounts.reduce((a, b) => a + b, 0);
    expect(trueSum).toBe(t.samples);
    expect(t.calibration.reduce((a, b) => a + b.count, 0)).toBe(t.samples);
    const s = report.aiScore;
    expect(s.buckets.reduce((a, b) => a + b.count, 0)).toBe(s.samples);
    expect(s.signAccuracyExcludingNeutralSamples).toBeLessThanOrEqual(s.samples);
    // Xac suat tung mau tong = 1 (kiem tra lai tren vai mau dau/cuoi).
    for (const idx of [0, 100, 4000, samples.length - 1]) {
      const sm = samples[idx] as { pUp: number; pSideways: number; pDown: number };
      expect(sm.pUp + sm.pSideways + sm.pDown).toBeCloseTo(1, 9);
    }
  });
});
