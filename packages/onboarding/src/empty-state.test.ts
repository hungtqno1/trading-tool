import { describe, expect, it } from "vitest";
import { latestLosingPaperTrade, paperLossStreak, selectWaitCopy } from "./empty-state";
import type { ClosedPaperTradeLike } from "./empty-state";

function trade(over: Partial<ClosedPaperTradeLike> = {}): ClosedPaperTradeLike {
  return {
    isPaper: true,
    pnl: null,
    pnlR: null,
    exitTs: 1000,
    followedPlan: true,
    ...over,
  };
}

describe("empty-state copy", () => {
  it("WAIT khong diem, khong ly do -> noSetupToday", () => {
    expect(selectWaitCopy({ decision: "WAIT", hasScores: false, reasons: [] })).toBe(
      "noSetupToday",
    );
  });

  it("WAIT khong diem, co ly do -> longWait", () => {
    expect(selectWaitCopy({ decision: "WAIT", hasScores: false, reasons: ["M1 chua dong"] })).toBe(
      "longWait",
    );
  });

  it("WAIT co diem hoac khong phai WAIT -> khong dung copy nay", () => {
    expect(selectWaitCopy({ decision: "WAIT", hasScores: true, reasons: [] })).toBe(null);
    expect(selectWaitCopy({ decision: "NO_TRADE", hasScores: false, reasons: [] })).toBe(null);
  });

  it("latestLosingPaperTrade: lenh Paper lo moi nhat; bo qua lenh Live/chua dong/lai", () => {
    const trades = [
      trade({ exitTs: 100, pnlR: -1 }),
      trade({ exitTs: 200, pnlR: 0.5 }),
      trade({ exitTs: 300, isPaper: false, pnlR: -2 }),
      trade({ exitTs: null, pnlR: -3 }),
      trade({ exitTs: 400, pnlR: -1.5, followedPlan: false }),
    ];
    expect(latestLosingPaperTrade(trades)?.exitTs).toBe(400);
    expect(latestLosingPaperTrade(trades)?.followedPlan).toBe(false);
    expect(latestLosingPaperTrade([trade({ pnlR: 1 })])).toBe(null);
  });

  it("latestLosingPaperTrade: bo qua lenh co followedPlan null (khong ro) — lay lenh cu hon da biet", () => {
    const trades = [
      trade({ exitTs: 100, pnlR: -1, followedPlan: true }),
      trade({ exitTs: 200, pnlR: -2, followedPlan: null }),
    ];
    // Lenh moi nhat (200) co followedPlan null -> khong dung de noi
    // "dung/sai ke hoach"; lay lenh 100 (followedPlan true).
    expect(latestLosingPaperTrade(trades)?.exitTs).toBe(100);
    expect(latestLosingPaperTrade(trades)?.followedPlan).toBe(true);
    // Chi co lenh null -> khong co dong lo Paper nao de hien.
    expect(latestLosingPaperTrade([trade({ exitTs: 200, pnlR: -2, followedPlan: null })])).toBe(
      null,
    );
    expect(
      latestLosingPaperTrade([trade({ exitTs: 200, pnlR: -2, followedPlan: undefined })]),
    ).toBe(null);
  });

  it("paperLossStreak: dem tu lenh moi nhat, cat khi gap lenh lai/hoa", () => {
    const trades = [
      trade({ exitTs: 100, pnlR: -1 }),
      trade({ exitTs: 200, pnlR: -0.5 }),
      trade({ exitTs: 300, pnlR: 1 }),
      trade({ exitTs: 400, pnlR: -2 }),
    ];
    expect(paperLossStreak(trades)).toBe(1);
    expect(paperLossStreak(trades.slice(0, 2))).toBe(2);
    expect(paperLossStreak([])).toBe(0);
  });
});
