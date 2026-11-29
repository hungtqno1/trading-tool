import { describe, expect, it, vi } from "vitest";
import { ServerClock } from "./clock.js";

describe("ServerClock", () => {
  it("chua sync thi isSynced() = false, now() gan gio may", () => {
    const clock = new ServerClock();
    expect(clock.isSynced()).toBe(false);
    expect(Math.abs(clock.now() - Date.now())).toBeLessThan(100);
  });

  it("sync() tinh offset = gio server - gio may", async () => {
    const clock = new ServerClock();
    const fakeServerTime = Date.now() + 1500;
    const offset = await clock.sync(async () => fakeServerTime);
    expect(offset).toBeGreaterThanOrEqual(1400);
    expect(offset).toBeLessThanOrEqual(1600);
    expect(clock.isSynced()).toBe(true);
    expect(Math.abs(clock.now() - fakeServerTime)).toBeLessThan(200);
  });

  it("sync() nem loi khi gio server khong hop le", async () => {
    const clock = new ServerClock();
    await expect(clock.sync(async () => Number.NaN)).rejects.toThrow();
  });

  it("setOffset() dung cho replay / test", () => {
    const clock = new ServerClock();
    clock.setOffset(5000);
    expect(clock.offset).toBe(5000);
    expect(() => clock.setOffset(Number.POSITIVE_INFINITY)).toThrow();
  });

  it("timeUntilClose() tinh dung thoi gian con lai cua nen", () => {
    const clock = new ServerClock();
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-28T00:04:30.000Z"));
      clock.setOffset(0);
      const open = Date.UTC(2026, 10, 28, 0, 0, 0);
      expect(clock.timeUntilClose(open, "M5")).toBe(30_000);
      expect(clock.secondsUntilClose(open, "M5")).toBe(30);
      expect(clock.timeUntilClose(open, "M1")).toBe(0); // da dong
    } finally {
      vi.useRealTimers();
    }
  });
});
