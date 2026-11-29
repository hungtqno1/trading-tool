import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { aiScoreDef } from "./ai/ai-score.js";
import { aiTrendDef } from "./ai/ai-trend.js";
import { INDICATOR_DEFS } from "./defs.js";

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

describe("NFR-02 — hieu nang update()", () => {
  it("10 chi bao dau danh sach tren 5000 nen: update() trung binh moi tick <= 50 ms", () => {
    // 10 chi bao dau theo thu tu registry (khong hard-code id).
    const defs10 = INDICATOR_DEFS.slice(0, 10);
    expect(defs10).toHaveLength(10);
    const candles = randomWalkCandles(5000, Date.UTC(2026, 10, 27), 3669, 20261127);
    const states = defs10.map((d) => d.create(d.defaults));
    for (const c of candles) {
      for (const st of states) st.commit(c);
    }
    const lastClose = (candles[candles.length - 1] as Candle).c;
    const nextTs = (candles[candles.length - 1] as Candle).ts + 60_000;
    const rounds = 200;
    let checksum = 0;
    const t0 = performance.now();
    for (let r = 0; r < rounds; r++) {
      const dc = ((r % 7) - 3) * 0.05;
      const running: Candle = {
        ts: nextTs,
        o: lastClose,
        h: lastClose + Math.abs(dc) + 0.3,
        l: lastClose - Math.abs(dc) - 0.3,
        c: lastClose + dc,
        v: 25,
        closed: false,
      };
      for (const st of states) {
        const out = st.update(running);
        for (const v of Object.values(out)) checksum += v ?? 0;
      }
    }
    const meanMsPerTick = (performance.now() - t0) / rounds;
    expect(Number.isFinite(checksum)).toBe(true);
    expect(meanMsPerTick).toBeLessThanOrEqual(50);
    // 200 lan update khong lam sai trang thai: commit that phai bang chay doi chung.
    const next: Candle = {
      ts: nextTs,
      o: lastClose,
      h: lastClose + 0.4,
      l: lastClose - 0.4,
      c: lastClose + 0.2,
      v: 25,
      closed: true,
    };
    const control = defs10.map((d) => d.create(d.defaults));
    for (const c of candles) {
      for (const st of control) st.commit(c);
    }
    states.forEach((st, i) => {
      expect(st.commit(next)).toEqual((control[i] as (typeof control)[number]).commit(next));
    });
  });

  it("10 chi bao gom ca 2 chi bao AI (8 chuan dau + ai-trend + ai-score) tren 5000 nen: update() trung binh moi tick <= 50 ms", () => {
    // 8 chi bao chuan dau registry + ca 2 chi bao AI (moi chi bao AI chay
    // 8-12 chi bao con ben trong).
    const defs10 = [...INDICATOR_DEFS.slice(0, 8), aiTrendDef, aiScoreDef];
    expect(defs10).toHaveLength(10);
    const candles = randomWalkCandles(5000, Date.UTC(2026, 10, 27), 3669, 20261127);
    const states = defs10.map((d) => d.create(d.defaults));
    for (const c of candles) {
      for (const st of states) st.commit(c);
    }
    const lastClose = (candles[candles.length - 1] as Candle).c;
    const nextTs = (candles[candles.length - 1] as Candle).ts + 60_000;
    const rounds = 200;
    let checksum = 0;
    const t0 = performance.now();
    for (let r = 0; r < rounds; r++) {
      const dc = ((r % 7) - 3) * 0.05;
      const running: Candle = {
        ts: nextTs,
        o: lastClose,
        h: lastClose + Math.abs(dc) + 0.3,
        l: lastClose - Math.abs(dc) - 0.3,
        c: lastClose + dc,
        v: 25,
        closed: false,
      };
      for (const st of states) {
        const out = st.update(running);
        for (const v of Object.values(out)) checksum += v ?? 0;
      }
    }
    const meanMsPerTick = (performance.now() - t0) / rounds;
    expect(Number.isFinite(checksum)).toBe(true);
    expect(meanMsPerTick).toBeLessThanOrEqual(50);
    const next: Candle = {
      ts: nextTs,
      o: lastClose,
      h: lastClose + 0.4,
      l: lastClose - 0.4,
      c: lastClose + 0.2,
      v: 25,
      closed: true,
    };
    const control = defs10.map((d) => d.create(d.defaults));
    for (const c of candles) {
      for (const st of control) st.commit(c);
    }
    states.forEach((st, i) => {
      expect(st.commit(next)).toEqual((control[i] as (typeof control)[number]).commit(next));
    });
  });
});
