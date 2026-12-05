import { describe, expect, it } from "vitest";
import { computePracticeWeek, practiceWeekDoneCount } from "./practice-week";

describe("practice week", () => {
  it("moi bat dau: chi muc paper3 tu dong, cac muc khac cho tick thu cong", () => {
    const items = computePracticeWeek({ closedPaperTrades: 0, offPlanPaperTrades: 0, manual: {} });
    expect(items.map((i) => i.id)).toEqual([
      "wait5",
      "paper3",
      "offPlanReview",
      "dailyLossCheck",
      "rereadStep1",
    ]);
    expect(items.find((i) => i.id === "paper3")).toMatchObject({ done: false, auto: true });
    // Chua co lenh sai ke hoach -> khong cho tick "xem lai lenh sai ke hoach".
    expect(items.find((i) => i.id === "offPlanReview")).toMatchObject({
      done: false,
      auto: false,
      enabled: false,
    });
    expect(practiceWeekDoneCount(items)).toBe(0);
  });

  it("3 lenh Paper da dong -> paper3 tu dong xong", () => {
    const items = computePracticeWeek({ closedPaperTrades: 3, offPlanPaperTrades: 1, manual: {} });
    expect(items.find((i) => i.id === "paper3")?.done).toBe(true);
    expect(items.find((i) => i.id === "offPlanReview")?.enabled).toBe(true);
  });

  it("tick thu cong duoc dem, khong dem muc auto chua du", () => {
    const items = computePracticeWeek({
      closedPaperTrades: 1,
      offPlanPaperTrades: 1,
      manual: { wait5: true, dailyLossCheck: true, rereadStep1: true },
    });
    expect(practiceWeekDoneCount(items)).toBe(3);
  });
});
