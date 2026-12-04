import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  FROZEN_OPEN_RUN_MIN,
  filterWeekendFillerCandles,
  isWeekendFillerCandle,
} from "./weekend-filler.js";
import type { Candle } from "./types.js";

const FIXTURES = fileURLToPath(new URL("../../../fixtures/", import.meta.url));
const MIN = 60_000;
// Thu Bay 28/11/2026 00:00 UTC — thi truong vang dong cua.
const SAT = Date.UTC(2026, 10, 28, 0, 0, 0);
// Thu Sau 27/11/2026 12:00 UTC — thi truong vang mo cua.
const FRI_NOON = Date.UTC(2026, 10, 27, 12, 0, 0);

function candle(ts: number, open: number, closeDelta = 0): Candle {
  const c = open + closeDelta;
  return { ts, o: open, h: Math.max(open, c), l: Math.min(open, c), c, v: 10, closed: true };
}

/** Chuoi n nen M1 lien tuc, cung open, close nhich nhe tung phut. */
function frozenRun(startTs: number, n: number, open = 3654.5): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < n; i++) {
    out.push(candle(startTs + i * MIN, open, (i % 7) * 0.01));
  }
  return out;
}

/** Chuoi n nen M1 lien tuc, open thay doi moi phut (thi truong that). */
function liveRun(startTs: number, n: number, startPrice = 3669): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < n; i++) {
    const o = startPrice + i * 0.1;
    out.push(candle(startTs + i * MIN, o, 0.05));
  }
  return out;
}

function readCsv(path: string): Candle[] {
  const raw = readFileSync(path, "utf-8");
  return raw
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "" && !l.startsWith("ts,"))
    .map((line) => {
      const [ts, o, h, l, c, v] = line.split(",").map(Number) as [
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      return { ts, o, h, l, c, v, closed: true };
    });
}

describe("filterWeekendFillerCandles", () => {
  it("loai chuoi open dong bang >= 30 nen trong cua so dong cua (vang)", () => {
    const { kept, dropped } = filterWeekendFillerCandles("XAUUSD", frozenRun(SAT, 40));
    expect(kept).toHaveLength(0);
    expect(dropped).toHaveLength(40);
  });

  it("giu chuoi open dong bang ngan hon nguong", () => {
    const { kept, dropped } = filterWeekendFillerCandles(
      "XAUUSD",
      frozenRun(SAT, FROZEN_OPEN_RUN_MIN - 1),
    );
    expect(kept).toHaveLength(FROZEN_OPEN_RUN_MIN - 1);
    expect(dropped).toHaveLength(0);
  });

  it("loai dung tai nguong 30 nen", () => {
    const { kept, dropped } = filterWeekendFillerCandles(
      "XAUUSD",
      frozenRun(SAT, FROZEN_OPEN_RUN_MIN),
    );
    expect(kept).toHaveLength(0);
    expect(dropped).toHaveLength(FROZEN_OPEN_RUN_MIN);
  });

  it("giu chuoi open dong bang trong gio mo cua (thu Sau)", () => {
    const { kept, dropped } = filterWeekendFillerCandles("XAUUSD", frozenRun(FRI_NOON, 40));
    expect(kept).toHaveLength(40);
    expect(dropped).toHaveLength(0);
  });

  it("giu chuoi open thay doi trong cua so dong cua (gia that van chay)", () => {
    const { kept, dropped } = filterWeekendFillerCandles("XAUUSD", liveRun(SAT, 60));
    expect(kept).toHaveLength(60);
    expect(dropped).toHaveLength(0);
  });

  it("khong loc coin (BTCUSDT giao dich ca cuoi tuan)", () => {
    const { kept, dropped } = filterWeekendFillerCandles("BTCUSDT", frozenRun(SAT, 40));
    expect(kept).toHaveLength(40);
    expect(dropped).toHaveLength(0);
  });

  it("chuoi cat ranh gioi: chi loai nen trong cua so dong cua", () => {
    // Thu Sau 21:45 -> thu Bay 00:30: 15 nen mo cua + 150 nen dong cua.
    const start = Date.UTC(2026, 10, 27, 21, 45, 0);
    const { kept, dropped } = filterWeekendFillerCandles("XAUUSD", frozenRun(start, 165));
    expect(kept).toHaveLength(15);
    expect(dropped).toHaveLength(150);
    expect(kept[kept.length - 1]?.ts).toBe(Date.UTC(2026, 10, 27, 21, 59, 0));
    expect(dropped[0]?.ts).toBe(Date.UTC(2026, 10, 27, 22, 0, 0));
  });

  it("ap dung cho XAGUSD nhu XAUUSD", () => {
    const { kept, dropped } = filterWeekendFillerCandles("XAGUSD", frozenRun(SAT, 40));
    expect(kept).toHaveLength(0);
    expect(dropped).toHaveLength(40);
  });

  it("dau vao chua sap xep van loc dung; khong sua mang dau vao", () => {
    const input = frozenRun(SAT, 40);
    const shuffled = [...input].reverse();
    const { kept, dropped } = filterWeekendFillerCandles("XAUUSD", shuffled);
    expect(kept).toHaveLength(0);
    expect(dropped).toHaveLength(40);
    expect(shuffled[0]?.ts).toBe(input[input.length - 1]?.ts); // mang goc khong doi
    expect(input).toHaveLength(40);
  });

  it("mang rong -> rong", () => {
    expect(filterWeekendFillerCandles("XAUUSD", [])).toEqual({ kept: [], dropped: [] });
  });

  it("du lieu that Twelve Data 45 ngay: chu nhat 29/11 loai het 823 nen, thu Sau 27/11 giu het", () => {
    const all = readCsv(`${FIXTURES}xauusd_m1_45d.csv`);
    const sunday = all.filter((c) => {
      const d = new Date(c.ts);
      return d.getUTCFullYear() === 2026 && d.getUTCMonth() === 10 && d.getUTCDate() === 29;
    });
    expect(sunday).toHaveLength(823);
    const sunResult = filterWeekendFillerCandles("XAUUSD", sunday);
    expect(sunResult.kept).toHaveLength(0);
    expect(sunResult.dropped).toHaveLength(823);

    const friday = all.filter((c) => {
      const d = new Date(c.ts);
      return d.getUTCFullYear() === 2026 && d.getUTCMonth() === 10 && d.getUTCDate() === 27;
    });
    expect(friday).toHaveLength(1440);
    const friResult = filterWeekendFillerCandles("XAUUSD", friday);
    expect(friResult.kept).toHaveLength(1440);
    expect(friResult.dropped).toHaveLength(0);
  });

  it("du lieu that: thu Bay 28/11 loai 765/1440 nen filler (chuoi dai nhat), phan con lai bien do nho nhung open thay doi", () => {
    const all = readCsv(`${FIXTURES}xauusd_m1_45d.csv`);
    const saturday = all.filter((c) => {
      const d = new Date(c.ts);
      return d.getUTCFullYear() === 2026 && d.getUTCMonth() === 10 && d.getUTCDate() === 28;
    });
    expect(saturday).toHaveLength(1440);
    const result = filterWeekendFillerCandles("XAUUSD", saturday);
    // Chuoi open dong bang dai nhat thu Bay la 663 nen; cac chuoi
    // ngan hon (< 30) khong dat nguong — giu lai de tranh loai nham
    // nen that (ngay thuong that co chuoi dai toi 28 nen, 30/10).
    expect(result.dropped).toHaveLength(765);
    expect(result.kept).toHaveLength(675);
  });

  it("fixture weekend cua TC-11 (2 khoi mo cua, chuoi dai nhat 2 nen) khong bi loc", () => {
    const weekend = readCsv(`${FIXTURES}xauusd_m1_weekend.csv`);
    expect(weekend).toHaveLength(240);
    const { kept, dropped } = filterWeekendFillerCandles("XAUUSD", weekend);
    expect(kept).toHaveLength(240);
    expect(dropped).toHaveLength(0);
  });
});

describe("isWeekendFillerCandle — M-01 (V11-4b §7.2)", () => {
  const H1 = 3_600_000;
  const D1 = 86_400_000;
  // Thu Bay 28/11/2026 00:00 UTC — trong cua so dong cua.
  const SAT_00 = Date.UTC(2026, 10, 28, 0, 0, 0);
  // Thu Sau 27/11/2026 21:00 UTC — nen H1 21:00-22:00 choi giua 2 cua so.
  const FRI_21 = Date.UTC(2026, 10, 27, 21, 0, 0);
  // Thu Sau 27/11/2026 22:00 UTC — bat dau cua so dong cua.
  const FRI_22 = Date.UTC(2026, 10, 27, 22, 0, 0);
  // Chu nhat 29/11/2026 21:00 UTC — nen H1 21:00-22:00 choi giua 2 cua so.
  const SUN_21 = Date.UTC(2026, 10, 29, 21, 0, 0);

  it("nen H1 thu Bay 00:00 UTC (vang) -> filler -> loai", () => {
    expect(isWeekendFillerCandle("XAUUSD", SAT_00, H1)).toBe(true);
    expect(isWeekendFillerCandle("XAGUSD", SAT_00, H1)).toBe(true);
  });

  it("nen H1 thu Sau 21:00 UTC (choi giua, co 1 gio giao dich that) -> giu", () => {
    expect(isWeekendFillerCandle("XAUUSD", FRI_21, H1)).toBe(false);
  });

  it("nen H1 thu Sau 22:00 UTC (toan bo trong cua so dong) -> loai", () => {
    expect(isWeekendFillerCandle("XAUUSD", FRI_22, H1)).toBe(true);
  });

  it("nen H1 Chu nhat 21:00 UTC (ket thuc dung luc mo cua lai 22:00, khong co gio giao dich that) -> loai", () => {
    expect(isWeekendFillerCandle("XAUUSD", SUN_21, H1)).toBe(true);
  });

  it("nen D1 thu Bay (toan bo trong cua so dong) -> loai", () => {
    expect(isWeekendFillerCandle("XAUUSD", SAT_00, D1)).toBe(true);
  });

  it("nen D1 thu Sau 00:00 (chua ca ngay giao dich) -> giu", () => {
    expect(isWeekendFillerCandle("XAUUSD", Date.UTC(2026, 10, 27, 0, 0, 0), D1)).toBe(false);
  });

  it("crypto 24/7: nen H1 BTC thu Bay -> giu (khong loc)", () => {
    expect(isWeekendFillerCandle("BTCUSDT", SAT_00, H1)).toBe(false);
    expect(isWeekendFillerCandle("ETHUSDT", SAT_00, D1)).toBe(false);
  });

  it("tfMs <= 0 hoac khong huu han -> khong phai filler", () => {
    expect(isWeekendFillerCandle("XAUUSD", SAT_00, 0)).toBe(false);
    expect(isWeekendFillerCandle("XAUUSD", SAT_00, Number.NaN)).toBe(false);
  });
});
