import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ReplayProvider } from "./replay.js";
import type { ProviderStatus, Tick } from "@goldpulse/core";

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "fixtures");
const BAR_COUNT = 48;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Doi dieu kien dung trong timeoutMs; tra ve dieu kien co dung khong. */
async function waitFor(cond: () => boolean, timeoutMs = 2000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (cond()) return true;
    await sleep(10);
  }
  return cond();
}

describe("ReplayProvider — scheduler noi tiep (Giai doan 1)", () => {
  it("toc do 0: phat du 48 tick theo thu tu CSV, khop close/ts cua history", async () => {
    const replay = new ReplayProvider(join(fixturesDir, "btcusdt_m1.csv"), "BTCUSDT", 0);
    await replay.connect();
    const candles = await replay.history("BTCUSDT", "1m", 0, Number.MAX_SAFE_INTEGER);
    expect(candles).toHaveLength(BAR_COUNT);

    const ticks: Tick[] = [];
    replay.subscribe(["BTCUSDT"], (t) => ticks.push(t));
    await sleep(20);
    expect(ticks).toHaveLength(BAR_COUNT);
    expect(replay.getEmittedCount()).toBe(BAR_COUNT);
    for (let i = 0; i < BAR_COUNT; i++) {
      const tick = ticks[i];
      const candle = candles[i];
      expect(tick?.symbol).toBe("BTCUSDT");
      expect(tick?.ts).toBe(candle?.ts);
      expect(tick?.last).toBe(candle?.c);
      expect(tick?.bid).toBe(candle?.c);
      expect(tick?.volume).toBe(candle?.v);
      if (i > 0) expect(tick?.ts).toBeGreaterThan(ticks[i - 1]?.ts ?? 0);
    }
    expect(replay.getSimulatedTime()).toBe(candles[BAR_COUNT - 1]?.ts);
  });

  it("unsubscribe dung phat, getEmittedCount giu nguyen", async () => {
    const replay = new ReplayProvider(join(fixturesDir, "xauusd_m1.csv"), "XAUUSD", 10);
    await replay.connect();
    const ticks: Tick[] = [];
    const off = replay.subscribe(["XAUUSD"], (t) => ticks.push(t));
    expect(await waitFor(() => ticks.length >= 3)).toBe(true);
    off();
    const stoppedAt = ticks.length;
    expect(stoppedAt).toBeGreaterThan(0);
    expect(stoppedAt).toBeLessThan(BAR_COUNT);
    expect(replay.getEmittedCount()).toBe(stoppedAt);
    await sleep(150);
    expect(ticks.length).toBe(stoppedAt);
    expect(replay.getEmittedCount()).toBe(stoppedAt);
  });

  it("history loc dung khoang [from, to]; serverTime = ts nen cuoi", async () => {
    const replay = new ReplayProvider(join(fixturesDir, "xauusd_m1.csv"), "XAUUSD");
    await replay.connect();
    const all = await replay.history("XAUUSD", "1m", 0, Number.MAX_SAFE_INTEGER);
    expect(all).toHaveLength(BAR_COUNT);
    const from = all[0]?.ts ?? 0;
    const to = all[9]?.ts ?? 0;
    expect(await replay.history("XAUUSD", "1m", from, to)).toHaveLength(10);
    expect(await replay.history("BTCUSDT", "1m", 0, Number.MAX_SAFE_INTEGER)).toHaveLength(0);
    expect(await replay.serverTime()).toBe(all[BAR_COUNT - 1]?.ts);
  });

  it("subscribe truoc connect() throw", () => {
    const replay = new ReplayProvider(join(fixturesDir, "btcusdt_m1.csv"), "BTCUSDT", 0);
    expect(() => replay.subscribe(["BTCUSDT"], () => undefined)).toThrow("Chua connect()");
  });

  it("pause/resume: dung phat khi pause, phat tiep khong trung, du 48 tick", async () => {
    const replay = new ReplayProvider(join(fixturesDir, "xauusd_m1.csv"), "XAUUSD", 10);
    await replay.connect();
    const ticks: Tick[] = [];
    replay.subscribe(["XAUUSD"], (t) => ticks.push(t));
    expect(await waitFor(() => ticks.length >= 3)).toBe(true);

    replay.pause();
    const pausedAt = ticks.length;
    expect(pausedAt).toBeGreaterThan(0);
    expect(pausedAt).toBeLessThan(BAR_COUNT);
    await sleep(150);
    expect(ticks.length).toBe(pausedAt);

    replay.resume();
    expect(await waitFor(() => ticks.length === BAR_COUNT)).toBe(true);
    expect(ticks).toHaveLength(BAR_COUNT);
    expect(replay.getEmittedCount()).toBe(BAR_COUNT);
    // Khong phat trung: ts tang nghiem ngat, moi tick 1 lan.
    expect(new Set(ticks.map((t) => t.ts)).size).toBe(BAR_COUNT);
    for (let i = 1; i < BAR_COUNT; i++) {
      expect(ticks[i]?.ts).toBeGreaterThan(ticks[i - 1]?.ts ?? 0);
    }
  });

  it("pause khong doi status", async () => {
    const replay = new ReplayProvider(join(fixturesDir, "xauusd_m1.csv"), "XAUUSD", 5);
    const statuses: ProviderStatus[] = [];
    replay.status$.subscribe((s) => statuses.push(s));
    await replay.connect();
    const ticks: Tick[] = [];
    replay.subscribe(["XAUUSD"], (t) => ticks.push(t));
    replay.pause();
    replay.resume();
    expect(await waitFor(() => ticks.length === BAR_COUNT)).toBe(true);
    expect(statuses).toEqual(["connected"]);
  });

  it("simulateDisconnect: status 'down', het tick moi, dong ho gia dung yen", async () => {
    const replay = new ReplayProvider(join(fixturesDir, "xauusd_m1.csv"), "XAUUSD", 10);
    const statuses: ProviderStatus[] = [];
    replay.status$.subscribe((s) => statuses.push(s));
    await replay.connect();
    const ticks: Tick[] = [];
    replay.subscribe(["XAUUSD"], (t) => ticks.push(t));
    expect(await waitFor(() => ticks.length >= 3)).toBe(true);

    replay.simulateDisconnect();
    expect(statuses[statuses.length - 1]).toBe("down");
    const stoppedAt = ticks.length;
    const frozenTime = replay.getSimulatedTime();
    expect(frozenTime).toBe(ticks[ticks.length - 1]?.ts);
    await sleep(150);
    expect(ticks.length).toBe(stoppedAt);
    expect(replay.getSimulatedTime()).toBe(frozenTime);
    expect(replay.getEmittedCount()).toBe(stoppedAt);
  });

  it("simulateReconnect: 'reconnecting' roi 'connected', phat tiep va du 48 tick", async () => {
    const replay = new ReplayProvider(join(fixturesDir, "xauusd_m1.csv"), "XAUUSD", 10);
    const statuses: ProviderStatus[] = [];
    replay.status$.subscribe((s) => statuses.push(s));
    await replay.connect();
    const ticks: Tick[] = [];
    replay.subscribe(["XAUUSD"], (t) => ticks.push(t));
    expect(await waitFor(() => ticks.length >= 3)).toBe(true);

    replay.simulateDisconnect();
    replay.simulateReconnect();
    expect(statuses).toEqual(["connected", "down", "reconnecting", "connected"]);
    expect(await waitFor(() => ticks.length === BAR_COUNT)).toBe(true);
    expect(ticks).toHaveLength(BAR_COUNT);
    expect(replay.getEmittedCount()).toBe(BAR_COUNT);
    expect(new Set(ticks.map((t) => t.ts)).size).toBe(BAR_COUNT);
  });

  it("setSpeed doi nhip phat giua chung; gia tri am coi nhu 0", async () => {
    const replay = new ReplayProvider(join(fixturesDir, "xauusd_m1.csv"), "XAUUSD", 20);
    await replay.connect();
    const ticks: Tick[] = [];
    replay.subscribe(["XAUUSD"], (t) => ticks.push(t));
    await sleep(65);
    // 20ms/nen: sau 65ms chi co vai tick (bien dong timer cho phep <= 6).
    expect(ticks.length).toBeGreaterThanOrEqual(1);
    expect(ticks.length).toBeLessThanOrEqual(6);

    replay.setSpeed(2);
    expect(await waitFor(() => ticks.length === BAR_COUNT)).toBe(true);
    expect(ticks).toHaveLength(BAR_COUNT);

    // Am -> 0: phat ngay lap tuc lien tiep.
    const fast = new ReplayProvider(join(fixturesDir, "btcusdt_m1.csv"), "BTCUSDT", 10);
    await fast.connect();
    fast.setSpeed(-10);
    const fastTicks: Tick[] = [];
    fast.subscribe(["BTCUSDT"], (t) => fastTicks.push(t));
    await sleep(20);
    expect(fastTicks).toHaveLength(BAR_COUNT);
    expect(fast.getEmittedCount()).toBe(BAR_COUNT);
  });

  it("getSimulatedTime tang dan theo tick; chua phat thi = ts nen dau; chua co nen thi = 0", async () => {
    const fresh = new ReplayProvider(join(fixturesDir, "btcusdt_m1.csv"), "BTCUSDT", 5);
    expect(fresh.getSimulatedTime()).toBe(0);

    const replay = new ReplayProvider(join(fixturesDir, "xauusd_m1.csv"), "XAUUSD", 5);
    await replay.connect();
    const candles = await replay.history("XAUUSD", "1m", 0, Number.MAX_SAFE_INTEGER);
    expect(replay.getSimulatedTime()).toBe(candles[0]?.ts);

    const ticks: Tick[] = [];
    replay.subscribe(["XAUUSD"], (t) => ticks.push(t));
    expect(await waitFor(() => ticks.length >= 5)).toBe(true);
    const midTime = replay.getSimulatedTime();
    expect(midTime).toBe(ticks[ticks.length - 1]?.ts);
    expect(midTime).toBeGreaterThan(candles[0]?.ts ?? 0);

    expect(await waitFor(() => ticks.length === BAR_COUNT)).toBe(true);
    expect(replay.getSimulatedTime()).toBe(candles[BAR_COUNT - 1]?.ts);
  });

  it("getEmittedCount dem dung theo tick da phat", async () => {
    const replay = new ReplayProvider(join(fixturesDir, "xauusd_m1.csv"), "XAUUSD", 0);
    await replay.connect();
    expect(replay.getEmittedCount()).toBe(0);
    const ticks: Tick[] = [];
    replay.subscribe(["XAUUSD"], (t) => ticks.push(t));
    await sleep(20);
    expect(replay.getEmittedCount()).toBe(ticks.length);
    expect(replay.getEmittedCount()).toBe(BAR_COUNT);
  });

  it("ohlcTicks: 4 tick/nen theo thu tu o/h/l/c, volume chi o tick close", async () => {
    const replay = new ReplayProvider(join(fixturesDir, "xauusd_m1.csv"), "XAUUSD", 0, {
      ohlcTicks: true,
    });
    await replay.connect();
    const candles = await replay.history("XAUUSD", "1m", 0, Number.MAX_SAFE_INTEGER);
    expect(candles).toHaveLength(BAR_COUNT);
    const ticks: Tick[] = [];
    replay.subscribe(["XAUUSD"], (t) => ticks.push(t));
    await sleep(20);
    expect(ticks).toHaveLength(BAR_COUNT * 4);
    expect(replay.getEmittedCount()).toBe(BAR_COUNT * 4);
    for (let i = 0; i < BAR_COUNT; i++) {
      const c = candles[i];
      const group = ticks.slice(i * 4, i * 4 + 4);
      expect(group.map((t) => t.ts)).toEqual([c?.ts, c?.ts, c?.ts, c?.ts]);
      expect(group.map((t) => t.last)).toEqual([c?.o, c?.h, c?.l, c?.c]);
      expect(group.map((t) => t.volume)).toEqual([0, 0, 0, c?.v]);
    }
    // Tong volume bang tong volume cac nen (khong nhan 4).
    const totalVol = ticks.reduce((s, t) => s + (t.volume ?? 0), 0);
    const expectVol = candles.reduce((s, c) => s + c.v, 0);
    expect(totalVol).toBeCloseTo(expectVol, 6);
  });

  it("mac dinh (khong ohlcTicks): 1 tick/nen mang gia dong", async () => {
    const replay = new ReplayProvider(join(fixturesDir, "xauusd_m1.csv"), "XAUUSD", 0);
    await replay.connect();
    const ticks: Tick[] = [];
    replay.subscribe(["XAUUSD"], (t) => ticks.push(t));
    await sleep(20);
    expect(ticks).toHaveLength(BAR_COUNT);
  });
});

describe("ReplayProvider — history HTF (V11-1b §2.2: gop fixture M1)", () => {
  /** Gom nen M1 thanh bucket theo ms, tinh OHLC giong CandleAggregator (tinh doc lap trong test). */
  function expectedBuckets(
    m1: Array<{ ts: number; o: number; h: number; l: number; c: number; v: number }>,
    bucketMs: number,
  ) {
    const map = new Map<number, { o: number; h: number; l: number; c: number; v: number }>();
    for (const c of m1) {
      const key = Math.floor(c.ts / bucketMs) * bucketMs;
      const b = map.get(key);
      if (!b) map.set(key, { o: c.o, h: c.h, l: c.l, c: c.c, v: c.v });
      else {
        b.h = Math.max(b.h, c.h);
        b.l = Math.min(b.l, c.l);
        b.c = c.c;
        b.v += c.v;
      }
    }
    return [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([ts, b]) => ({ ts, ...b, closed: true }));
  }

  it("1h/4h/1day gop dung tu fixture M1 (48 nen)", async () => {
    const replay = new ReplayProvider(join(fixturesDir, "xauusd_m1.csv"), "XAUUSD");
    await replay.connect();
    const m1 = await replay.history("XAUUSD", "1m", 0, Number.MAX_SAFE_INTEGER);
    expect(m1).toHaveLength(BAR_COUNT);
    for (const [tf, bucketMs] of [
      ["1h", 3_600_000],
      ["4h", 14_400_000],
      ["1day", 86_400_000],
    ] as const) {
      const got = await replay.history("XAUUSD", tf, 0, Number.MAX_SAFE_INTEGER);
      const expected = expectedBuckets(m1, bucketMs);
      expect(got).toEqual(expected);
      expect(got.length).toBeGreaterThanOrEqual(1);
      expect(got.length).toBeLessThanOrEqual(m1.length);
    }
  });
});
