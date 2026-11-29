import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { aiTrendDef } from "./ai-trend.js";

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

function randomWalkCandles(n: number, seed: number): Candle[] {
  const rand = mulberry32(seed);
  const out: Candle[] = [];
  let prev = 3669;
  for (let i = 0; i < n; i++) {
    const close = prev + (rand() - 0.5) * 2;
    const open = prev;
    const high = Math.max(open, close) + rand() * 0.5;
    const low = Math.min(open, close) - rand() * 0.5;
    out.push({
      ts: BASE + i * 60_000,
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

describe("ai-trend — AI dự báo xu hướng", () => {
  it("warmup 55: toan null truoc nen 55, khac null tu nen 55", () => {
    expect(aiTrendDef.warmup(aiTrendDef.defaults)).toBe(55);
    const candles = randomWalkCandles(60, 20261127);
    const st = aiTrendDef.create(aiTrendDef.defaults);
    const outs = candles.map((c) => st.commit(c));
    for (let i = 0; i < 54; i++) {
      expect(outs[i]).toEqual({ up: null, sideways: null, down: null, confidence: null });
    }
    const out55 = outs[54] as Record<string, number | null>;
    expect(out55.up).not.toBeNull();
    expect(out55.sideways).not.toBeNull();
    expect(out55.down).not.toBeNull();
    expect(out55.confidence).not.toBeNull();
  });

  it("sau warmup: xac suat trong [0,1], tong = 1, confidence = max", () => {
    const candles = randomWalkCandles(200, 20261127);
    const st = aiTrendDef.create(aiTrendDef.defaults);
    for (const c of candles) {
      const out = st.commit(c);
      if (out.up === null) continue;
      expect(out.up).toBeGreaterThanOrEqual(0);
      expect(out.up).toBeLessThanOrEqual(1);
      expect(out.sideways).toBeGreaterThanOrEqual(0);
      expect(out.sideways).toBeLessThanOrEqual(1);
      expect(out.down).toBeGreaterThanOrEqual(0);
      expect(out.down).toBeLessThanOrEqual(1);
      expect((out.up as number) + (out.sideways as number) + (out.down as number)).toBeCloseTo(
        1,
        9,
      );
      expect(out.confidence).toBeCloseTo(
        Math.max(out.up as number, out.sideways as number, out.down as number),
        12,
      );
    }
  });

  it("TC-03: update nhieu bien the roi commit = commit truc tiep; nen missing bo qua", () => {
    const candles = randomWalkCandles(120, 20261127);
    const a = aiTrendDef.create(aiTrendDef.defaults);
    const expected = candles.map((c) => a.commit(c));
    const b = aiTrendDef.create(aiTrendDef.defaults);
    for (let i = 0; i < 50; i++) b.commit(candles[i] as Candle);
    const running = candles[50] as Candle;
    for (const dc of [-5, -1, 0.5, 3, 10]) {
      b.update({ ...running, c: running.c + dc, h: running.h + dc, l: running.l + dc });
    }
    expect(b.commit(running)).toEqual(expected[50]);
    for (let i = 51; i < candles.length; i++) {
      expect(b.commit(candles[i] as Candle)).toEqual(expected[i]);
    }
    // Nen missing giua nen 100 va 101: moi gia tri sau do giong he chay A.
    const cState = aiTrendDef.create(aiTrendDef.defaults);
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
    const a = aiTrendDef.create(aiTrendDef.defaults);
    const b = aiTrendDef.create(aiTrendDef.defaults);
    for (const c of candles) {
      expect(a.commit(c)).toEqual(b.commit(c));
    }
  });

  it("update tren nen dang chay khong doi gia tri da commit", () => {
    const candles = randomWalkCandles(80, 20261127);
    const st = aiTrendDef.create(aiTrendDef.defaults);
    for (const c of candles) st.commit(c);
    const running: Candle = {
      ts: BASE + 80 * 60_000,
      o: 3700,
      h: 3710,
      l: 3690,
      c: 3705,
      v: 25,
      closed: false,
    };
    const tentative = st.update(running);
    expect(st.commit({ ...running, c: 3695, h: 3700, l: 3690, closed: true })).not.toEqual(
      tentative,
    );
    // Commit that phai bang chay doi chung commit truc tiep.
    const control = aiTrendDef.create(aiTrendDef.defaults);
    for (const c of candles) control.commit(c);
    const st2 = aiTrendDef.create(aiTrendDef.defaults);
    for (const c of candles) st2.commit(c);
    st2.update(running);
    expect(st2.commit({ ...running, c: 3695, h: 3700, l: 3690, closed: true })).toEqual(
      control.commit({ ...running, c: 3695, h: 3700, l: 3690, closed: true }),
    );
  });

  it("validate tham so: chi chap nhan modelVersion v1", () => {
    expect(() => aiTrendDef.create({ modelVersion: "v2" })).toThrow(/modelVersion/);
    expect(() => aiTrendDef.warmup({ modelVersion: "v2" })).toThrow(/modelVersion/);
  });
});
