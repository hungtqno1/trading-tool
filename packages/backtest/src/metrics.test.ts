import { describe, expect, it } from "vitest";
import { computeK1Metrics, type K1TradeInput } from "./metrics.js";

/**
 * K1 (§4.1): 7 chi so + phu. So lieu tinh tay, khong lay tu code.
 *
 * Fixture A (tien day du, equity0 = 10.000):
 *   pnlMoney: +100, -50, +30, -20, -20  (tong +40)
 *   pnlR:     +2, -1, +0.6, -0.4, -0.4 (tong +0.8)
 *   -> totalTrades 5, netReturn 0,004, expectancy 8 USD, expectancyR 0,16,
 *      PF 130/90, maxDD 40 (dinh 100 -> day 60: 100-50+30-20-20 = 40),
 *      averageR 0,16, maxStreak 2, currentStreak 2,
 *      winRate 0,4, grossWin 130, grossLoss 90, avgWin 65, avgLoss 30,
 *      equity [10100, 10050, 10080, 10060, 10040].
 *   Duong von: 10000 -> 10100 (dinh) -> 10050 -> 10080 -> 10060 -> 10040.
 *   DD lon nhat: dinh 10100 xuong 10040 = 60? Kiem lai: dinh sau lenh 1
 *   la 10100; day thap nhat sau do la 10040 (cuoi) -> DD = 60.
 *   (DD tinh tu dinh 10100, khong phai tu dinh 10080.)
 */
function tradeA(pnlMoney: number, pnlR: number, exitTs: number, ambiguous = false): K1TradeInput {
  return { entryTs: exitTs - 60_000, exitTs, pnl: pnlMoney / 10, pnlMoney, pnlR, ambiguous };
}

describe("computeK1Metrics — K1 du 7 chi so", () => {
  it("fixture A: du 7 chi so + phu, so tinh tay", () => {
    const trades = [
      tradeA(100, 2, 1),
      tradeA(-50, -1, 2),
      tradeA(30, 0.6, 3),
      tradeA(-20, -0.4, 4),
      tradeA(-20, -0.4, 5, true),
    ];
    const m = computeK1Metrics(trades, { equity0: 10_000 });
    expect(m.totalTrades).toBe(5);
    expect(m.netReturn).toBeCloseTo(0.004, 12);
    expect(m.expectancy).toBeCloseTo(8, 12);
    expect(m.expectancyR).toBeCloseTo(0.16, 12);
    expect(m.profitFactor).toBeCloseTo(130 / 90, 12);
    expect(m.maxDrawdown).toBe(60);
    expect(m.averageR).toBeCloseTo(0.16, 12);
    expect(m.maxConsecutiveLosses).toBe(2);
    expect(m.currentConsecutiveLosses).toBe(2);
    expect(m.winRate).toBeCloseTo(0.4, 12);
    expect(m.grossWin).toBe(130);
    expect(m.grossLoss).toBe(90);
    expect(m.avgWin).toBe(65);
    expect(m.avgLoss).toBe(30);
    expect(m.ambiguousCount).toBe(1);
    expect(m.equityCurve).toEqual([10100, 10050, 10080, 10060, 10040]);
    expect(m.totalPnlMoney).toBe(40);
    expect(m.totalPnlR).toBeCloseTo(0.8, 12);
    expect(m.totalPnl).toBe(40);
    expect(m.unit).toBe("money");
    expect(m.moneyNote).toBeNull();
  });

  it("khong trade -> 0/null (PF 0 giu hanh vi cu, khong phai null)", () => {
    const m = computeK1Metrics([]);
    expect(m.totalTrades).toBe(0);
    expect(m.netReturn).toBeNull();
    expect(m.expectancy).toBeNull();
    expect(m.expectancyR).toBeNull();
    expect(m.profitFactor).toBe(0);
    expect(m.maxDrawdown).toBe(0);
    expect(m.averageR).toBeNull();
    expect(m.maxConsecutiveLosses).toBe(0);
    expect(m.currentConsecutiveLosses).toBe(0);
    expect(m.winRate).toBe(0);
    expect(m.equityCurve).toEqual([]);
    expect(m.totalPnlMoney).toBeNull();
    expect(m.totalPnl).toBe(0);
    expect(m.unit).toBe("price");
    expect(m.moneyNote).toBeNull();
  });

  it("chi thang -> PF Infinity; chi thua -> PF 0", () => {
    const wins = computeK1Metrics([tradeA(50, 1, 1), tradeA(20, 0.4, 2)]);
    expect(wins.profitFactor).toBe(Number.POSITIVE_INFINITY);
    expect(wins.maxDrawdown).toBe(0);
    const losses = computeK1Metrics([tradeA(-50, -1, 1), tradeA(-20, -0.4, 2)]);
    expect(losses.profitFactor).toBe(0);
    expect(losses.maxDrawdown).toBe(70);
  });

  it("SPEC_MISSING: 1 lenh thieu pnlMoney -> chi so tien null + note, chi so gia van tinh", () => {
    const trades: K1TradeInput[] = [
      tradeA(100, 2, 1),
      { entryTs: 0, exitTs: 2, pnl: -5, pnlMoney: null, pnlR: null, ambiguous: false },
      tradeA(30, 0.6, 3),
    ];
    const m = computeK1Metrics(trades, { equity0: 10_000 });
    expect(m.totalTrades).toBe(3);
    expect(m.netReturn).toBeNull();
    expect(m.expectancy).toBeNull();
    expect(m.expectancyR).toBeNull();
    expect(m.averageR).toBeNull();
    expect(m.totalPnlMoney).toBeNull();
    expect(m.unit).toBe("price");
    expect(m.moneyNote).toContain("SPEC_MISSING");
    // Chi so gia tinh tren pnl gia: +10, -5, +3 -> PF 13/5, DD 5.
    expect(m.profitFactor).toBeCloseTo(13 / 5, 12);
    expect(m.maxDrawdown).toBe(5);
    expect(m.winRate).toBeCloseTo(2 / 3, 12);
    expect(m.grossWin).toBe(13);
    expect(m.grossLoss).toBe(5);
    expect(m.equityCurve).toEqual([10010, 10005, 10008]);
  });

  it("chuoi thua: max 3, current reset khi thang; hoa von cat chuoi", () => {
    const seq = (p: number, i: number): K1TradeInput => tradeA(p, p / 50, i);
    const m = computeK1Metrics([
      seq(10, 1),
      seq(-10, 2),
      seq(-10, 3),
      seq(0, 4), // hoa von cat chuoi
      seq(-10, 5),
      seq(-10, 6),
      seq(-10, 7),
      seq(10, 8),
    ]);
    expect(m.maxConsecutiveLosses).toBe(3);
    expect(m.currentConsecutiveLosses).toBe(0);
  });

  it("sap xep theo exitTs (khong phu thuoc thu tu dau vao)", () => {
    const trades = [tradeA(100, 2, 3), tradeA(-50, -1, 1), tradeA(30, 0.6, 2)];
    const ordered = computeK1Metrics(trades);
    const straight = computeK1Metrics([tradeA(-50, -1, 1), tradeA(30, 0.6, 2), tradeA(100, 2, 3)]);
    expect(ordered.equityCurve).toEqual(straight.equityCurve);
    expect(ordered.maxDrawdown).toBe(straight.maxDrawdown);
  });

  it("equity0 <= 0 -> throw", () => {
    expect(() => computeK1Metrics([], { equity0: 0 })).toThrow(/equity0/);
    expect(() => computeK1Metrics([], { equity0: -5 })).toThrow(/equity0/);
  });
});
