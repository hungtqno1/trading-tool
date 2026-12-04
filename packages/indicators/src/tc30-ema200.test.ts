import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { isWeekendFillerCandle } from "@goldpulse/core";
import { emaDef } from "./ema.js";

/**
 * TC-30 (a) — V11-4b §12.2/§12.5: EMA200 cua 100 nen H4 cuoi lech
 * <= 1e-6 so voi tham chieu TA-Lib (fixtures/reference/
 * tc30_ema200_expected.json, sinh boi fixtures/generate_fixtures.py).
 *
 * Fixture: 600 nen H4 XAUUSD tong hop (598 that + 2 filler thu Bay
 * 05/12/2026). EMA tinh tren 598 nen DA LOC filler (M-01), khong
 * tinh tren 600 nen tho — filler khong phai gia giao dich.
 * Quy uoc seed EMA: SMA cua 200 gia dong dau (giong emaDef, giong
 * TA-Lib, giong fixtures/reference/reference.py).
 */

const TOLERANCE = 1e-6;
const H4_MS = 4 * 60 * 60 * 1000;
const EMA_PERIOD = 200;

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const FIXTURE_CSV = join(REPO_ROOT, "fixtures", "xauusd_h4_600.csv");
const EXPECTED_JSON = join(REPO_ROOT, "fixtures", "reference", "tc30_ema200_expected.json");

interface ExpectedFile {
  meta: {
    candles_total: number;
    candles_after_filter: number;
    dropped_ts: number[];
    ema_period: number;
    first_non_null_index: number;
    method: string;
  };
  values: { ema200: (number | null)[] };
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
const KEPT = CANDLES.filter((c) => !isWeekendFillerCandle("XAUUSD", c.ts, H4_MS));
const DROPPED = CANDLES.filter((c) => isWeekendFillerCandle("XAUUSD", c.ts, H4_MS));

function appEma200(candles: readonly Candle[]): (number | null)[] {
  const def = emaDef.create({ period: EMA_PERIOD });
  return candles.map((c) => def.commit(c).value ?? null);
}

describe("TC-30 (a) — EMA200 H4 doi chieu TA-Lib", () => {
  it("fixture co 600 nen, loc M-01 giu 598, loai dung 2 nen filler thu Bay", () => {
    expect(CANDLES).toHaveLength(EXPECTED.meta.candles_total);
    expect(KEPT).toHaveLength(EXPECTED.meta.candles_after_filter);
    expect(DROPPED.map((c) => c.ts)).toEqual(EXPECTED.meta.dropped_ts);
    expect(EXPECTED.meta.ema_period).toBe(EMA_PERIOD);
    expect(EXPECTED.values.ema200).toHaveLength(KEPT.length);
  });

  it("EMA200 cua app (emaDef, period 200) khop tham chieu TA-Lib <= 1e-6", () => {
    const got = appEma200(KEPT);
    const want = EXPECTED.values.ema200;
    expect(got).toHaveLength(want.length);
    // Nen dau tien khac null: chi so 199 (seed = SMA 200 nen dau).
    expect(got.slice(0, EXPECTED.meta.first_non_null_index).every((v) => v === null)).toBe(true);
    expect(got[EXPECTED.meta.first_non_null_index]).not.toBeNull();
    const diffs: number[] = [];
    for (let i = 0; i < got.length; i++) {
      const g = got[i];
      const w = want[i];
      if (g === undefined || w === undefined) {
        throw new Error(`thieu gia tri EMA200 tai chi so ${i}`);
      }
      if (g === null || w === null) {
        expect(g).toBe(w);
      } else {
        diffs.push(Math.abs(g - w));
      }
    }
    expect(diffs).toHaveLength(KEPT.length - EXPECTED.meta.first_non_null_index);
    const maxDiff = Math.max(...diffs);
    expect(maxDiff).toBeLessThanOrEqual(TOLERANCE);
    // Rieng 100 nen cuoi (yeu cau TC-30): bao cao lech lon nhat.
    const last100 = diffs.slice(-100);
    expect(Math.max(...last100)).toBeLessThanOrEqual(TOLERANCE);
  });
});
