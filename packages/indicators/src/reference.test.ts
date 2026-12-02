import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { INDICATOR_DEFS } from "./defs.js";

/**
 * Harness doi chieu Giai doan 2 (TC-02): gia tri ky vong doc lap
 * (fixtures/reference/expected_5000.json, sinh boi
 * fixtures/reference/reference.py tu dac ta docs/gd2-indicator-spec.md
 * muc 4) doi chieu voi tung IndicatorDef trong ./defs.js.
 *
 * Moi def chay `create(defaults)` + `commit()` qua toan bo 5000 nen M1
 * cua fixtures/xauusd_m1_5000.csv; assert sai so tuyet doi toi da
 * <= 1e-6 cho moi chi bao, so ca null / non-null. Khi fail, bao cao
 * in ro sai so lon nhat tung chi bao (tung key, kem so nen).
 *
 * Du lieu la random walk mau, KHONG phai gia that.
 */

const TOLERANCE = 1e-6;

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const FIXTURE_CSV = join(REPO_ROOT, "fixtures", "xauusd_m1_5000.csv");
const EXPECTED_JSON = join(REPO_ROOT, "fixtures", "reference", "expected_5000.json");

type ExpectedValues = Record<string, Record<string, (number | null)[]>>;

interface ExpectedFile {
  meta: { candles: number; fixture: string };
  values: ExpectedValues;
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

const EXPECTED_IDS = [
  "sma",
  "ema",
  "ema-cloud",
  "supertrend",
  "psar",
  "vwap",
  "bollinger",
  "atr",
  "rsi",
  "stochastic",
  "macd",
  "adx",
  "pivot",
  "liquidity",
  "order-block",
] as const;

/**
 * Danh sach chuan day du (V11-2): 15 id tren + 4 chi bao volume moi
 * (volume/obv/mfi/cmf, sau adx, theo thu tu registry). Chi 15 id
 * trong EXPECTED_IDS co gia tri ky vong trong file JSON 5000 nen;
 * 4 chi bao moi duoc kiem bang fixture tinh tay trong file test
 * rieng (volume/obv/mfi/cmf.test.ts), chua co trong file tham chieu.
 */
const STANDARD_IDS = [
  "sma",
  "ema",
  "ema-cloud",
  "supertrend",
  "psar",
  "vwap",
  "bollinger",
  "atr",
  "rsi",
  "stochastic",
  "macd",
  "adx",
  "volume",
  "obv",
  "mfi",
  "cmf",
  "pivot",
  "liquidity",
  "order-block",
] as const;

describe("Doi chieu tham chieu doc lap — 19 chi bao chuan, 15 co gia tri tham chieu tren 5000 nen (TC-02)", () => {
  it("fixture va file ky vong co du 5000 nen", () => {
    expect(CANDLES).toHaveLength(5000);
    expect(EXPECTED.meta.candles).toBe(5000);
    expect(EXPECTED.meta.fixture).toBe("xauusd_m1_5000.csv");
  });

  it("defs co du 19 chi bao chuan, dung id va thu tu registry (2 chi bao AI\n   ai-trend/ai-score dung sau danh sach chuan, doi chieu rieng o\n   ai-reference.test.ts — khong nam trong file ky vong 5000 nen nay)", () => {
    expect(INDICATOR_DEFS.slice(0, 19).map((d) => d.id)).toEqual([...STANDARD_IDS]);
    expect(INDICATOR_DEFS.map((d) => d.id).slice(19)).toEqual(["ai-trend", "ai-score"]);
  });

  // Chi 15 chi bao chuan co gia tri ky vong trong file nay; 2 chi bao AI
  // doi chieu rieng o ai-reference.test.ts.
  for (const def of INDICATOR_DEFS.filter((d) =>
    (EXPECTED_IDS as readonly string[]).includes(d.id),
  )) {
    it(`chi bao ${def.id}: sai so toi da <= ${TOLERANCE} tren 5000 nen`, () => {
      const expectedForId = EXPECTED.values[def.id];
      expect(expectedForId).toBeDefined();
      if (expectedForId === undefined) return;

      const state = def.create(def.defaults);
      const got: Record<string, (number | null)[]> = {};
      for (const key of Object.keys(expectedForId)) got[key] = [];
      const missingKeys = new Set<string>();
      for (const candle of CANDLES) {
        const out = state.commit(candle);
        for (const key of Object.keys(expectedForId)) {
          const arr = got[key];
          if (arr === undefined) continue;
          const value = out[key];
          if (value === undefined) {
            // Def khong tra key nay: ghi nhan rieng, khong gia la null
            // (neu khong se am tham pass o cac nen ky vong null).
            missingKeys.add(key);
            arr.push(null);
          } else {
            arr.push(value);
          }
        }
      }

      const problems: string[] = [];
      if (missingKeys.size > 0) {
        problems.push(`${def.id}: def khong tra cac key: ${[...missingKeys].sort().join(", ")}`);
      }
      const summary: string[] = [];
      for (const [key, expectedArr] of Object.entries(expectedForId)) {
        const gotArr = got[key];
        if (gotArr === undefined || gotArr.length !== expectedArr.length) {
          problems.push(`${def.id}.${key}: thieu key trong output cua def`);
          continue;
        }
        let maxDiff = 0;
        let maxDiffCandle = -1;
        let nullMismatches = 0;
        let firstNullMismatch = -1;
        for (let i = 0; i < expectedArr.length; i++) {
          const e = expectedArr[i];
          const g = gotArr[i];
          if (e === null || e === undefined) {
            if (g !== null && g !== undefined) {
              nullMismatches += 1;
              if (firstNullMismatch < 0) firstNullMismatch = i + 1;
            }
            continue;
          }
          if (g === null || g === undefined) {
            nullMismatches += 1;
            if (firstNullMismatch < 0) firstNullMismatch = i + 1;
            continue;
          }
          const diff = Math.abs(e - g);
          if (diff > maxDiff) {
            maxDiff = diff;
            maxDiffCandle = i + 1;
          }
        }
        summary.push(
          `${def.id}.${key}: maxDiff=${maxDiff.toExponential(3)}` +
            (maxDiffCandle > 0 ? ` @nen ${maxDiffCandle}` : "") +
            `, nullMismatch=${nullMismatches}` +
            (firstNullMismatch > 0 ? ` (dau tien nen ${firstNullMismatch})` : ""),
        );
        if (maxDiff > TOLERANCE || nullMismatches > 0) {
          problems.push(
            `${def.id}.${key}: maxDiff=${maxDiff.toExponential(3)}` +
              (maxDiffCandle > 0 ? ` @nen ${maxDiffCandle}` : "") +
              ` (gioi han ${TOLERANCE}), nullMismatch=${nullMismatches}` +
              (firstNullMismatch > 0 ? ` (dau tien nen ${firstNullMismatch})` : ""),
          );
        }
      }
      if (problems.length > 0) {
        // Khi fail: in ro sai so lon nhat tung key cua chi bao nay.
        console.warn(`[reference] FAIL ${def.id}:\n  ${summary.join("\n  ")}`);
      }
      expect(problems).toEqual([]);
    });
  }
});
