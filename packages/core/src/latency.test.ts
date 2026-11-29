import { describe, expect, it } from "vitest";
import { EventBus } from "./event-bus.js";
import { ServerClock } from "./clock.js";
import { MarketDataHub } from "./market-data-hub.js";
import type { Candle, Tick } from "./types.js";
// Test-only: core khong phu thuoc package providers (chieu phu thuoc
// nguoc lai), nen import tuong doi truc tiep file memory-replay de dung
// provider that thay vi fake — chi dung trong test, khong dung o src.
import { MemoryReplayProvider } from "../../providers/src/memory-replay.js";

/**
 * NFR-01 — do tre duong du lieu (tick -> Hub -> bus -> handler).
 * Do bang performance.now() tai handler bus "tick": khoang cach giua
 * cac lan handler duoc goi lien tiep xap xi do tre xu ly tung tick
 * trong tien trinh (replay speed 0 phat lien tiep, khong cho mang).
 * Day la do tre DUONG DU LIEU, CHUA gom render — NFR-03 (>= 50 FPS)
 * chi kiem chung duoc tren may that cua nguoi dung.
 */
describe("NFR-01 duong du lieu tick -> bus", () => {
  it("p95 khoang cach giua cac tick handler <= 500 ms (fixture 1440 nen)", async () => {
    const startTs = 1_790_000_000_000;
    const candles: Candle[] = [];
    for (let i = 0; i < 1440; i++) {
      const c = 3600 + (i % 50);
      candles.push({
        ts: startTs + i * 60_000,
        o: c,
        h: c + 1,
        l: c - 1,
        c,
        v: 10,
        closed: true,
      });
    }
    const bus = new EventBus();
    const clock = new ServerClock();
    const hub = new MarketDataHub(bus, clock, { preloadHistory: false });
    const provider = new MemoryReplayProvider(candles, "XAUUSD", 0);

    const arrivalTimes: number[] = [];
    const seen: Tick[] = [];
    bus.on("tick", (t) => {
      arrivalTimes.push(performance.now());
      seen.push(t);
    });

    const t0 = performance.now();
    await hub.start("XAUUSD", provider);
    const totalMs = performance.now() - t0;

    expect(seen).toHaveLength(1440);
    expect(hub.candles("XAUUSD", 1)).toHaveLength(1440);
    expect(arrivalTimes).toHaveLength(1440);

    const gaps: number[] = [];
    for (let i = 1; i < arrivalTimes.length; i++) {
      const prev = arrivalTimes[i - 1];
      const cur = arrivalTimes[i];
      if (prev !== undefined && cur !== undefined) gaps.push(cur - prev);
    }
    gaps.sort((a, b) => a - b);
    const p95 = gaps[Math.floor(0.95 * (gaps.length - 1))] ?? Number.POSITIVE_INFINITY;
    const max = gaps[gaps.length - 1] ?? 0;
    // Tong thoi gian xu ly 1440 tick cung phai nho hon nhieu so voi gioi han
    expect(totalMs).toBeLessThan(500);
    expect(p95).toBeLessThanOrEqual(500);
    expect(max).toBeLessThanOrEqual(500);
    hub.stop("XAUUSD");
  });
});
