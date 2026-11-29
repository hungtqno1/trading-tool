import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { INDICATOR_DEFS } from "./defs.js";

/** Random walk co dinh seed — tai tao duoc, khong phu thuoc fixture ngoai. */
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

function randomWalkCandles(n: number, startTs: number, startPrice: number, seed: number): Candle[] {
  const rand = mulberry32(seed);
  const out: Candle[] = [];
  let prev = startPrice;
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

function loadFixture1Day(): Candle[] {
  const path = fileURLToPath(new URL("../../../fixtures/xauusd_m1_1day.csv", import.meta.url));
  const lines = readFileSync(path, "utf-8").trim().split("\n").slice(1);
  return lines.map((line) => {
    const [ts, o, h, l, c, v] = line.split(",").map(Number);
    return { ts, o, h, l, c, v, closed: true } as Candle;
  });
}

function firstNonNullIndex(values: (number | null)[]): number {
  return values.findIndex((v) => v !== null);
}

function assertFiniteRecord(out: Record<string, number | null>): void {
  for (const v of Object.values(out)) {
    expect(v === null || Number.isFinite(v)).toBe(true);
  }
}

describe("TC-03 — update/commit nhat quan, nen missing khong lam lech", () => {
  // 200 nen, bat dau 23:00 ngay 27/11 -> vuot qua nua dem (2 ngay UTC).
  const candles = randomWalkCandles(200, Date.UTC(2026, 10, 27, 23, 0, 0), 3669, 20261127);

  it.each(INDICATOR_DEFS.map((d) => [d.id] as [string]))(
    "def %s: update nhieu bien the roi commit = commit truc tiep; nen da chot khong doi",
    (id) => {
      const def = INDICATOR_DEFS.find((d) => d.id === id);
      expect(def).toBeDefined();
      if (def === undefined) return;
      // Chay A: commit thang toan bo.
      const a = def.create(def.defaults);
      const expected = candles.map((c) => a.commit(c));
      // Chay B: commit 50 nen, update 5 bien the cua nen 51, roi commit that.
      const b = def.create(def.defaults);
      for (let i = 0; i < 50; i++) b.commit(candles[i] as Candle);
      const running = candles[50] as Candle;
      for (const dc of [-5, -1, 0.5, 3, 10]) {
        b.update({ ...running, c: running.c + dc, h: running.h + dc, l: running.l + dc });
      }
      expect(b.commit(running)).toEqual(expected[50]);
      for (let i = 51; i < candles.length; i++) {
        expect(b.commit(candles[i] as Candle)).toEqual(expected[i]);
      }
      // Chay C: chen 1 nen missing (ts ngay hom sau, gia tri cuc doan) giua
      // nen 100 va 101 — moi gia tri sau do phai giong he chay A.
      const cState = def.create(def.defaults);
      for (let i = 0; i < 100; i++) cState.commit(candles[i] as Candle);
      const missing: Candle = {
        ts: Date.UTC(2026, 10, 29, 12, 0, 0),
        o: 99999,
        h: 99999,
        l: 1,
        c: 1,
        v: 0,
        closed: true,
        missing: true,
      };
      expect(cState.commit(missing)).toEqual(expected[99]);
      for (let i = 100; i < candles.length; i++) {
        expect(cState.commit(candles[i] as Candle)).toEqual(expected[i]);
      }
    },
  );

  it("fixture 1day (1440 nen): khong NaN, warmup khop dac ta muc 3/4", () => {
    const fixture = loadFixture1Day();
    expect(fixture).toHaveLength(1440);
    // Vi tri xuat hien khac null dau tien (dem tu 1) cho tung key.
    const firstSeen: Record<string, Record<string, number>> = {
      sma: { value: 20 },
      ema: { value: 21 },
      "ema-cloud": { fast: 21, slow: 55 },
      supertrend: { value: 11, dir: 11 },
      psar: { value: 2 },
      vwap: { value: 1 },
      bollinger: { upper: 20, middle: 20, lower: 20 },
      atr: { value: 15 },
      rsi: { value: 15, ma: 23 },
      stochastic: { k: 16, d: 18 },
      macd: { macd: 26, signal: 34, histogram: 34 },
      adx: { adx: 28, plusDi: 15, minusDi: 15 },
    };
    for (const def of INDICATOR_DEFS) {
      const st = def.create(def.defaults);
      const outs = fixture.map((c) => st.commit(c));
      for (const out of outs) assertFiniteRecord(out);
      const expectedKeys = firstSeen[def.id];
      if (expectedKeys !== undefined) {
        for (const [key, first1Based] of Object.entries(expectedKeys)) {
          const idx = firstNonNullIndex(outs.map((o) => o[key] ?? null));
          expect(idx).toBe(first1Based - 1);
        }
      } else {
        // pivot: fixture chi co 1 ngay UTC -> toan null.
        // liquidity / order-block: chi kiem tra kieu gia tri, khong doi warmup.
        if (def.id === "pivot") {
          for (const out of outs) {
            expect(Object.values(out).every((v) => v === null)).toBe(true);
          }
        }
      }
    }
  });
});
