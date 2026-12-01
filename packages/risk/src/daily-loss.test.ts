import { describe, expect, it } from "vitest";
import { DailyLossTracker, dayKey } from "./daily-loss.js";

/** 2026-11-30 23:59 giờ VN = 16:59 UTC. */
const NOV30_2359_VN = Date.UTC(2026, 10, 30, 16, 59, 0);
/** 2026-12-01 00:01 giờ VN = 17:01 UTC. */
const DEC01_0001_VN = Date.UTC(2026, 10, 30, 17, 1, 0);
/** 2026-12-01 10:00 giờ VN = 03:00 UTC. */
const DEC01_1000_VN = Date.UTC(2026, 10, 30, 3, 0, 0);

describe("dayKey — ngày theo giờ Việt Nam (UTC+7)", () => {
  it("23:59 +07 hôm trước và 00:01 +07 hôm sau là 2 ngày khác nhau", () => {
    expect(dayKey(NOV30_2359_VN)).toBe("2026-11-30");
    expect(dayKey(DEC01_0001_VN)).toBe("2026-12-01");
  });

  it("mốc 00:00 UTC vẫn là ngày hôm trước theo giờ VN", () => {
    // 2026-12-01 00:00 UTC = 07:00 giờ VN ngày 01/12
    expect(dayKey(Date.UTC(2026, 11, 1, 0, 0, 0))).toBe("2026-12-01");
    // 2026-11-30 16:00 UTC = 23:00 giờ VN ngày 30/11
    expect(dayKey(Date.UTC(2026, 10, 30, 16, 0, 0))).toBe("2026-11-30");
  });
});

describe("DailyLossTracker — công thức R3 §3.4", () => {
  it("realized lỗ + floating âm cộng dồn vào dailyLoss", () => {
    const tracker = new DailyLossTracker(10000, 0.02);
    tracker.recordRealized(-100, DEC01_1000_VN);
    tracker.setFloating(-30);
    expect(tracker.dailyLoss()).toBe(130);
  });

  it("floating dương không trừ vào loss", () => {
    const tracker = new DailyLossTracker(10000, 0.02);
    tracker.recordRealized(-100, DEC01_1000_VN);
    tracker.setFloating(50);
    expect(tracker.dailyLoss()).toBe(100);
  });

  it("realized lãi làm giảm loss trong ngày", () => {
    const tracker = new DailyLossTracker(10000, 0.02);
    tracker.recordRealized(50, DEC01_1000_VN);
    tracker.recordRealized(-80, DEC01_1000_VN);
    expect(tracker.dailyLoss()).toBe(30);
  });

  it("limitAmount = equity đầu ngày × pct; chạm ngưỡng (>=) thì isLimitHit", () => {
    const tracker = new DailyLossTracker(10000, 0.02);
    expect(tracker.limitAmount()).toBe(200);
    tracker.recordRealized(-199, DEC01_1000_VN);
    expect(tracker.isLimitHit()).toBe(false);
    tracker.recordRealized(-1, DEC01_1000_VN);
    expect(tracker.dailyLoss()).toBe(200);
    expect(tracker.isLimitHit()).toBe(true);
  });

  it("floating âm chạm ngưỡng cũng tính là hit", () => {
    const tracker = new DailyLossTracker(10000, 0.02);
    tracker.recordRealized(-150, DEC01_1000_VN);
    tracker.setFloating(-60);
    expect(tracker.dailyLoss()).toBe(210);
    expect(tracker.isLimitHit()).toBe(true);
  });
});

describe("DailyLossTracker — reset ngày", () => {
  it("recordRealized sang ngày mới tự xóa số liệu ngày cũ", () => {
    const tracker = new DailyLossTracker(10000, 0.02);
    tracker.recordRealized(-150, NOV30_2359_VN);
    tracker.setFloating(-40);
    expect(tracker.dailyLoss()).toBe(190);
    tracker.recordRealized(-10, DEC01_0001_VN);
    expect(tracker.getCurrentDayKey()).toBe("2026-12-01");
    expect(tracker.dailyLoss()).toBe(10);
  });

  it("resetForDay sang ngày mới: xóa cũ + cập nhật equity đầu ngày", () => {
    const tracker = new DailyLossTracker(10000, 0.02);
    tracker.recordRealized(-150, NOV30_2359_VN);
    tracker.resetForDay(DEC01_0001_VN, 9800);
    expect(tracker.dailyLoss()).toBe(0);
    expect(tracker.getDayStartEquity()).toBe(9800);
    expect(tracker.limitAmount()).toBe(196);
    expect(tracker.getCurrentDayKey()).toBe("2026-12-01");
  });

  it("resetForDay trong cùng ngày là no-op (không cho reset tay để gỡ giới hạn)", () => {
    const tracker = new DailyLossTracker(10000, 0.02);
    tracker.recordRealized(-150, DEC01_1000_VN);
    tracker.resetForDay(DEC01_1000_VN, 50000);
    expect(tracker.dailyLoss()).toBe(150);
    expect(tracker.getDayStartEquity()).toBe(10000);
  });

  it("tracker mới chưa có dữ liệu: dailyLoss 0, chưa hit", () => {
    const tracker = new DailyLossTracker(10000, 0.02);
    expect(tracker.getCurrentDayKey()).toBeNull();
    expect(tracker.dailyLoss()).toBe(0);
    expect(tracker.isLimitHit()).toBe(false);
  });
});
