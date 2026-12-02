import { describe, expect, it } from "vitest";
import type { Candle, ProviderStatus, Tick } from "@goldpulse/core";
import { MemoryReplayProvider } from "./memory-replay.js";

function candles(n: number, startTs = 1_700_000_000_000): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < n; i++) {
    const c = 100 + i;
    out.push({
      ts: startTs + i * 60_000,
      o: c,
      h: c + 1,
      l: c - 1,
      c,
      v: 10 + i,
      closed: true,
    });
  }
  return out;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("MemoryReplayProvider", () => {
  it("history() loc dung theo [from, to]; symbol khac tra rong", async () => {
    const p = new MemoryReplayProvider(candles(5), "XAUUSD");
    await p.connect();
    const all = candles(5);
    const got = await p.history("XAUUSD", "1m", all[1]?.ts ?? 0, all[3]?.ts ?? 0);
    expect(got.map((c) => c.ts)).toEqual([all[1]?.ts, all[2]?.ts, all[3]?.ts]);
    expect(await p.history("BTCUSDT", "1m", 0, Number.MAX_SAFE_INTEGER)).toEqual([]);
    expect(await p.symbols()).toEqual(["XAUUSD"]);
    // serverTime = ts nen cuoi
    expect(await p.serverTime()).toBe(all[4]?.ts);
  });

  it("subscribe phat du tick (speed 0), dung thu tu va gia dong", async () => {
    const data = candles(5);
    const p = new MemoryReplayProvider(data, "XAUUSD", 0);
    await p.connect();
    const seen: Tick[] = [];
    p.subscribe(["XAUUSD"], (t) => seen.push(t));
    expect(seen).toHaveLength(5);
    expect(seen.map((t) => t.last)).toEqual([100, 101, 102, 103, 104]);
    expect(seen.map((t) => t.ts)).toEqual(data.map((c) => c.ts));
    expect(p.getEmittedCount()).toBe(5);
    expect(p.getSimulatedTime()).toBe(data[4]?.ts);
  });

  it("ohlcTicks: 4 tick/nen o/h/l/c, trai thoi gian trong phut (+0/+15/+30/+45s)", async () => {
    const data = candles(3);
    const p = new MemoryReplayProvider(data, "XAUUSD", 0, { ohlcTicks: true });
    await p.connect();
    const seen: Tick[] = [];
    p.subscribe(["XAUUSD"], (t) => seen.push(t));
    expect(seen).toHaveLength(12);
    expect(p.getTotalTicks()).toBe(12);
    for (let i = 0; i < 3; i++) {
      const c = data[i];
      const group = seen.slice(i * 4, i * 4 + 4);
      expect(group.map((t) => t.ts)).toEqual([
        c?.ts,
        (c?.ts ?? 0) + 15_000,
        (c?.ts ?? 0) + 30_000,
        (c?.ts ?? 0) + 45_000,
      ]);
      expect(group.map((t) => t.last)).toEqual([c?.o, c?.h, c?.l, c?.c]);
      expect(group.map((t) => t.volume)).toEqual([0, 0, 0, c?.v]);
    }
    // Gio gia lap = ts tick cuoi (nen cuoi +45s).
    expect(p.getSimulatedTime()).toBe((data[2]?.ts ?? 0) + 45_000);
  });

  it("pause/resume khong phat trung, phat het tong so tick", async () => {
    const data = candles(6);
    const p = new MemoryReplayProvider(data, "XAUUSD", 15);
    await p.connect();
    const seen: number[] = [];
    p.subscribe(["XAUUSD"], (t) => seen.push(t.ts));
    await sleep(40); // phat duoc 2-3 tick
    p.pause();
    const atPause = seen.length;
    expect(atPause).toBeGreaterThanOrEqual(1);
    expect(atPause).toBeLessThan(6);
    await sleep(60);
    expect(seen).toHaveLength(atPause); // pause that su dung
    p.resume();
    await sleep(200);
    expect(seen).toHaveLength(6);
    expect(seen).toEqual(data.map((c) => c.ts)); // khong trung, khong thieu
    expect(p.getEmittedCount()).toBe(6);
  });

  it("disconnect/reconnect doi status; sau reconnect tiep tuc phat", async () => {
    const data = candles(4);
    const p = new MemoryReplayProvider(data, "XAUUSD", 15);
    const statuses: ProviderStatus[] = [];
    p.status$.subscribe((s) => statuses.push(s));
    await p.connect();
    expect(statuses).toContain("connected");
    const seen: number[] = [];
    p.subscribe(["XAUUSD"], (t) => seen.push(t.ts));
    await sleep(25);
    p.simulateDisconnect();
    expect(statuses[statuses.length - 1]).toBe("down");
    const atDown = seen.length;
    await sleep(50);
    expect(seen).toHaveLength(atDown);
    p.simulateReconnect();
    expect(statuses).toContain("reconnecting");
    expect(statuses[statuses.length - 1]).toBe("connected");
    await sleep(150);
    expect(seen).toHaveLength(4);
    expect(seen).toEqual(data.map((c) => c.ts));
  });

  it("subscribe truoc connect() thi throw; setSpeed doi toc do", async () => {
    const p = new MemoryReplayProvider(candles(3), "XAUUSD", 100);
    expect(() => p.subscribe(["XAUUSD"], () => undefined)).toThrow(/Chua connect/);
    await p.connect();
    const seen: number[] = [];
    p.subscribe(["XAUUSD"], (t) => seen.push(t.ts));
    expect(seen).toHaveLength(1); // tick dau phat ngay
    p.setSpeed(0); // phat ngay phan con lai
    expect(seen).toHaveLength(3);
  });
});

describe("MemoryReplayProvider — history HTF (V11-1b §2.2: gop M1)", () => {
  it("120 nen M1 -> 1h gop dung bucket gio (o/h/l/c/v cong don)", async () => {
    const data = candles(120);
    const p = new MemoryReplayProvider(data, "XAUUSD");
    await p.connect();
    const h1 = await p.history("XAUUSD", "1h", 0, Number.MAX_SAFE_INTEGER);
    // Gom doc lap: bucket theo gio UTC.
    const buckets = new Map<number, { o: number; h: number; l: number; c: number; v: number }>();
    for (const c of data) {
      const key = Math.floor(c.ts / 3_600_000) * 3_600_000;
      const b = buckets.get(key);
      if (!b) buckets.set(key, { o: c.o, h: c.h, l: c.l, c: c.c, v: c.v });
      else {
        b.h = Math.max(b.h, c.h);
        b.l = Math.min(b.l, c.l);
        b.c = c.c;
        b.v += c.v;
      }
    }
    const expected = [...buckets.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([ts, b]) => ({ ts, ...b, closed: true }));
    expect(h1).toEqual(expected);
    expect(h1.length).toBeGreaterThanOrEqual(2);
    // 4h va 1day cung gop dung (chi kiem so luong + tong volume bao toan).
    const h4 = await p.history("XAUUSD", "4h", 0, Number.MAX_SAFE_INTEGER);
    expect(h4.reduce((s, c) => s + c.v, 0)).toBe(data.reduce((s, c) => s + c.v, 0));
    const d1 = await p.history("XAUUSD", "1day", 0, Number.MAX_SAFE_INTEGER);
    expect(d1.reduce((s, c) => s + c.v, 0)).toBe(data.reduce((s, c) => s + c.v, 0));
    expect(d1.length).toBeLessThanOrEqual(h1.length);
  });
});
