import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isWeekendFillerCandle } from "./weekend-filler.js";

/**
 * TC-30 (c) — V11-4b §12.2/§7.2 (M-01): 600 nen H4 co 2 nen filler
 * cuoi tuan -> loc truoc khi tinh, warm-up dem 598 (chua du 600 nen
 * that can cho EMA200 H4 -> chua ready).
 *
 * 2 nen filler: H4 thu Bay 05/12/2026 00:00 va 04:00 UTC — toan bo
 * [ts, ts+4h) nam trong cua so thi truong dong cua (thu Sau 22:00 UTC
 * -> Chu nhat 22:00 UTC). Nen H1/H4 "choi" (vd. thu Sau 20:00-24:00,
 * chua 1 gio giao dich that) duoc GIU theo M-01.
 */

const H4_MS = 4 * 60 * 60 * 1000;
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const FIXTURE_CSV = join(REPO_ROOT, "fixtures", "xauusd_h4_600.csv");

// 2 slot filler thu Bay 05/12/2026 (UTC).
const FILLER_TS = [1796428800000, 1796443200000];

function loadTimestamps(): number[] {
  const text = readFileSync(FIXTURE_CSV, "utf-8");
  return text
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => Number(line.split(",")[0]));
}

const TS = loadTimestamps();
const KEPT = TS.filter((ts) => !isWeekendFillerCandle("XAUUSD", ts, H4_MS));
const DROPPED = TS.filter((ts) => isWeekendFillerCandle("XAUUSD", ts, H4_MS));

describe("TC-30 (c) — warm-up dem 598 sau khi loc filler H4", () => {
  it("fixture co dung 600 nen H4", () => {
    expect(TS).toHaveLength(600);
  });

  it("loc dung 2 nen filler thu Bay, giu 598 nen that", () => {
    expect(DROPPED).toEqual(FILLER_TS);
    expect(KEPT).toHaveLength(598);
  });

  it("2 nen filler co OHLC phang (gia dong bang — filler tong hop cua provider)", () => {
    const text = readFileSync(FIXTURE_CSV, "utf-8");
    const rows = text.trim().split("\n").slice(1);
    for (const ts of FILLER_TS) {
      const row = rows.find((r) => Number(r.split(",")[0]) === ts);
      expect(row).toBeDefined();
      const [, o, h, l, c] = (row as string).split(",");
      expect(o).toBe(h);
      expect(h).toBe(l);
      expect(l).toBe(c);
    }
  });

  it("nen H4 thu Sau 20:00-24:00 (choi giua 2 cua so) duoc GIU, khong bi loc", () => {
    // Thu Sau 04/12/2026 20:00 UTC = 1796414400000; khoang chua 20:00-22:00
    // giao dich that nen M-01 giu (kiem tra 2 dau mut).
    const straddleTs = 1796414400000;
    expect(TS).toContain(straddleTs);
    expect(isWeekendFillerCandle("XAUUSD", straddleTs, H4_MS)).toBe(false);
    expect(KEPT).toContain(straddleTs);
  });

  it("crypto khong bi loc filler cuoi tuan (giao dich 24/7)", () => {
    for (const ts of FILLER_TS) {
      expect(isWeekendFillerCandle("BTCUSDT", ts, H4_MS)).toBe(false);
    }
  });
});
