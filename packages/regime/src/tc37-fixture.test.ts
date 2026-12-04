import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { detectRegime, type RegimeInput } from "./index.js";
import type { Regime } from "./types.js";

/**
 * TC-37 — V11-4b §12.2/§12.5: 6 doan du lieu tay lam
 * (fixtures/tc37_regime_segments.json), moi doan phan loai dung 1 regime;
 * doan cuoi vua UPTREND vua ATR percentile >= 90 -> HIGH_VOLATILITY
 * (uu tien cao hon). Test nay doc SO LIEU TU FIXTURE FILE, khong
 * hard-code lai so trong test — gia tri chi bao dat tay theo nguong
 * thiet ke §2, xem 'method' tung doan trong fixture + fixtures/README.md.
 */

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const FIXTURE_JSON = join(REPO_ROOT, "fixtures", "tc37_regime_segments.json");

interface Segment {
  id: string;
  expectedRegime: Regime;
  method: string;
  closedCandles: { ts: number; o: number; h: number; l: number; c: number; volume: number }[];
  input: RegimeInput;
}

interface FixtureFile {
  meta: { test: string; design: string; source: string; method: string };
  segments: Segment[];
}

function loadFixture(): FixtureFile {
  return JSON.parse(readFileSync(FIXTURE_JSON, "utf-8")) as FixtureFile;
}

const FIXTURE = loadFixture();

describe("TC-37 — 6 doan regime tay lam (fixture file)", () => {
  it("fixture co dung 6 doan, moi doan co 10 nen dong + input day du", () => {
    expect(FIXTURE.meta.test).toBe("TC-37");
    expect(FIXTURE.segments).toHaveLength(6);
    expect(FIXTURE.segments.map((s) => s.id)).toEqual([
      "uptrend",
      "downtrend",
      "range",
      "high_volatility_atr",
      "uncertain",
      "high_volatility_priority",
    ]);
    for (const s of FIXTURE.segments) {
      expect(s.closedCandles).toHaveLength(10);
      expect(s.closedCandles[9]?.c).toBe(s.input.close);
      expect(s.method.length).toBeGreaterThan(0);
    }
  });

  it.each(FIXTURE.segments)("doan $id -> $expectedRegime", (segment) => {
    const r = detectRegime(segment.input);
    expect(r.regime).toBe(segment.expectedRegime);
  });

  it("doan uu tien: vua UPTREND vua ATR >= 90 -> HIGH_VOLATILITY, khong phai UPTREND", () => {
    const priority = FIXTURE.segments.find((s) => s.id === "high_volatility_priority");
    expect(priority).toBeDefined();
    const input = (priority as Segment).input;
    // Kiem tra rieng: neu ha ATR percentile xuong < 90 thi cung input
    // phai ra UPTREND (chung minh HIGH_VOLATILITY den tu uu tien ATR).
    expect(detectRegime(input).regime).toBe("HIGH_VOLATILITY");
    expect(detectRegime({ ...input, atrPercentile: 50 }).regime).toBe("UPTREND");
  });
});
