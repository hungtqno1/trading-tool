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

describe("credit-queue — sliding window 60s (V11-1b §5.1, D-29)", () => {
  it("bat dau trong cua so (8 cho); acquire(6) con 2; acquire(3) phai cho moc cu nhat het han (60s)", async () => {
    const clock = fakeClock();
    const queue = new CreditQueue({ creditsPerMinute: 8 }, { now: clock.now, sleep: clock.sleep });
    expect(queue.availableNow()).toBe(8);
    await queue.acquire(6);
    expect(queue.availableNow()).toBe(2);
    await queue.acquire(3);
    expect(clock.sleeps).toEqual([60_000]);
    // Luc t=60s ca 6 moc t=0 het han, chi con 3 moc vua cap.
    expect(queue.availableNow()).toBe(5);
  });

  it("khong refill dan: 30s sau burst van 0 cho; dung 60s thi ca 8 moc het han", async () => {
    const clock = fakeClock();
    const queue = new CreditQueue({ creditsPerMinute: 8 }, { now: clock.now, sleep: clock.sleep });
    await queue.acquire(8);
    expect(queue.availableNow()).toBe(0);
    clock.advance(30_000);
    expect(queue.availableNow()).toBe(0);
    clock.advance(29_999);
    expect(queue.availableNow()).toBe(0);
    clock.advance(1);
    expect(queue.availableNow()).toBe(8);
  });

  it("burst toi da 8: acquire(8) ngay lap tuc; acquire(1) tiep theo phai cho tron 60s", async () => {
    const clock = fakeClock();
    const queue = new CreditQueue({ creditsPerMinute: 8 }, { now: clock.now, sleep: clock.sleep });
    await queue.acquire(8);
    expect(clock.sleeps).toEqual([]);
    await queue.acquire(1);
    expect(clock.sleeps).toEqual([60_000]);
  });

  it("regression: khong bao gio cap > 8 trong bat ky cua so truot 60s nao", async () => {
    const clock = fakeClock();
    const queue = new CreditQueue({ creditsPerMinute: 8 }, { now: clock.now, sleep: clock.sleep });
    const grantTimes: number[] = [];
    for (let i = 0; i < 24; i++) {
      await queue.acquire(1);
      grantTimes.push(clock.nowMs());
    }
    for (const t of grantTimes) {
      const inWindow = grantTimes.filter((g) => g > t - 60_000 && g <= t).length;
      expect(inWindow).toBeLessThanOrEqual(8);
    }
    expect(grantTimes).toEqual([
      ...Array<number>(8).fill(0),
      ...Array<number>(8).fill(60_000),
      ...Array<number>(8).fill(120_000),
    ]);
  });

  it("moc rai rac: chi moc cu nhat het han moi giai phong dung so cho tuong ung", async () => {
    const clock = fakeClock();
    const queue = new CreditQueue({ creditsPerMinute: 8 }, { now: clock.now, sleep: clock.sleep });
    await queue.acquire(4);
    clock.advance(20_000);
    await queue.acquire(4);
    expect(queue.availableNow()).toBe(0);
    clock.advance(40_000);
    expect(queue.availableNow()).toBe(4);
    await queue.acquire(5);
    expect(clock.sleeps).toEqual([20_000]);
    expect(clock.nowMs()).toBe(80_000);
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
    expect(clock.sleeps).toEqual([60_000]);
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

  it("cold start 4 symbol = 24 credits: 8 ngay + 8 luc 60s + 8 luc 120s", async () => {
    const clock = fakeClock();
    const queue = new CreditQueue({ creditsPerMinute: 8 }, { now: clock.now, sleep: clock.sleep });
    for (let i = 0; i < 24; i++) {
      await queue.acquire(1);
    }
    expect(clock.sleeps).toEqual([60_000, 60_000]);
    expect(clock.nowMs()).toBe(120_000);
  });
});
