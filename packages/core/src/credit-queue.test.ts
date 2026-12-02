import { describe, expect, it } from "vitest";
import { CreditQueue } from "./index.js";

/** Dong ho gia cho test: now() doc bien, sleep() nhay thoi gian thay vi doi that. */
function fakeClock() {
  let nowMs = 0;
  const sleeps: number[] = [];
  return {
    now: () => nowMs,
    sleep: async (ms: number): Promise<void> => {
      sleeps.push(ms);
      nowMs += ms;
    },
    sleeps,
    advance: (ms: number): void => {
      nowMs += ms;
    },
    nowMs: () => nowMs,
  };
}

describe("credit-queue — token bucket (V11-1b §5.1, D-29)", () => {
  it("bat dau day bucket (8 token); acquire(6) con 2; acquire(3) phai cho ~7,5s", async () => {
    const clock = fakeClock();
    const queue = new CreditQueue({ creditsPerMinute: 8 }, { now: clock.now, sleep: clock.sleep });
    expect(queue.availableNow()).toBe(8);
    await queue.acquire(6);
    expect(queue.availableNow()).toBe(2);
    await queue.acquire(3);
    // Thieu 1 token: refill 8/60 token/giay -> cho 7,5s.
    expect(clock.sleeps).toEqual([7500]);
    expect(queue.availableNow()).toBeCloseTo(0, 9);
  });

  it("refill dung toc do: 30s cho 4 token; khong vuot suc chua 8", async () => {
    const clock = fakeClock();
    const queue = new CreditQueue({ creditsPerMinute: 8 }, { now: clock.now, sleep: clock.sleep });
    await queue.acquire(8);
    expect(queue.availableNow()).toBe(0);
    clock.advance(30_000);
    expect(queue.availableNow()).toBeCloseTo(4, 9);
    clock.advance(60_000);
    expect(queue.availableNow()).toBe(8);
    clock.advance(600_000);
    expect(queue.availableNow()).toBe(8);
  });

  it("burst toi da 8: acquire(8) ngay lap tuc; acquire(1) tiep theo phai cho 7,5s", async () => {
    const clock = fakeClock();
    const queue = new CreditQueue({ creditsPerMinute: 8 }, { now: clock.now, sleep: clock.sleep });
    await queue.acquire(8);
    expect(clock.sleeps).toEqual([]);
    await queue.acquire(1);
    expect(clock.sleeps).toEqual([7500]);
  });

  it("FIFO: request toi truoc duoc phuc vu truoc", async () => {
    const clock = fakeClock();
    const queue = new CreditQueue({ creditsPerMinute: 8 }, { now: clock.now, sleep: clock.sleep });
    await queue.acquire(8);
    const order: string[] = [];
    const first = queue.acquire(1).then(() => order.push("first"));
    const second = queue.acquire(1).then(() => order.push("second"));
    const third = queue.acquire(1).then(() => order.push("third"));
    await Promise.all([first, second, third]);
    expect(order).toEqual(["first", "second", "third"]);
    // Moi acquire cho 7,5s (1 token) — tong 3 lan sleep.
    expect(clock.sleeps).toEqual([7500, 7500, 7500]);
  });

  it("acquire vuot suc chua thi throw ngay; so khong hop le thi throw", async () => {
    const queue = new CreditQueue({ creditsPerMinute: 8 });
    expect(() => queue.acquire(9)).toThrow(/vuot suc chua/);
    expect(() => queue.acquire(0)).toThrow();
    expect(() => queue.acquire(-1)).toThrow();
    expect(() => queue.acquire(1.5)).toThrow();
    expect(() => new CreditQueue({ creditsPerMinute: 0 })).toThrow();
    expect(() => new CreditQueue({ creditsPerMinute: -8 })).toThrow();
  });

  it("cold start 4 symbol = 24 credits: 8 ngay + 16 cho (~2 phut) — khop uoc tinh R7 §3.2", async () => {
    const clock = fakeClock();
    const queue = new CreditQueue({ creditsPerMinute: 8 }, { now: clock.now, sleep: clock.sleep });
    // 24 lan acquire(1) lien tiep.
    for (let i = 0; i < 24; i++) {
      await queue.acquire(1);
    }
    // 8 dau mien phi, 16 sau moi cai cho 7,5s = 120s.
    expect(clock.sleeps).toHaveLength(16);
    expect(clock.sleeps.every((s) => s === 7500)).toBe(true);
    expect(clock.nowMs()).toBe(120_000);
  });
});
