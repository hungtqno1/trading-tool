import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import type { AlertRule } from "@goldpulse/alerts";
import { BacktestRunner, computeMetrics, emptyResult } from "./runner.js";
import type { BacktestTrade } from "./runner.js";
import { MemoryReplayProvider } from "../../providers/src/memory-replay.js";
import { ReplayProvider } from "../../providers/src/replay.js";

/**
 * Kiem chung bang TINH TAY — tieu chi GĐ5 (stub cu ghi:
 * "Ket qua backtest phai khop tinh tay tren 1 bo mau nho").
 *
 * Fixture 24 nen M1, moc mo T0 = 30/11/2026 12:00 UTC, moi nen co
 * h = c + 2, l = c - 2 (tru nen 21/22/23, xem duoi) nen True Range
 * luon = 4, ATR(14) Wilder = 4,00 tu nen 15 tro di (seed = trung binh
 * 14 TR dau = 4; lam tron Wilder giu ATR = 4 khi TR khong doi).
 *
 * Rule BUY: price >= 100, M1, lead 60s (hieu dung M1 = 30s),
 * stability 3s, cooldown 1 nen. Tick mo phong/nen: O/H/L/C o
 * +0/+15/+30/+45s. De PRE can 3 tick lien tiep thoa (tick thu 3 o
 * +30s, con lai 30s >= lead hieu dung) roi CONFIRM o dong nen.
 *
 * Dong gia (close) theo nen:
 *   0..9:  90..99   (o = c-1)
 *   10:    100      (o 99,  h 102, l 98)  — tick low pha on dinh
 *   11:    101      (o 100, h 103, l 99)  — tick low pha on dinh
 *   12..14: 101     (o 101, h 103, l 99)  — tick low pha on dinh
 *   15:    102      (o 102, h 104, l 100) — 4 tick >= 100 -> PRE + CONFIRM
 *   16:    104, 17: 106, 18: 108, 19: 110, 20: 112 (o = c-2)
 *   21:    110      (o 112, h 112, l 108)
 *   22:    108      (o 110, h 110, l 106)
 *   23:    99       (o 108, h 108, l 98)
 *
 * Tinh tay:
 * - Nen 0..14: khong co PRE/CONFIRM nao (nen 8/9 chi 1 tick high vuot
 *   100 roi mat; nen 10..14 luon co 1 tick low < 100 pha on dinh).
 * - Nen 15: PRE o +30s, CONFIRM o dong nen, vao 102, ATR = 4 ->
 *   SL = 102 - 1,5*4 = 96, TP = 102 + 3*4 = 114.
 * - Nen 16: cooldown (khong danh gia). Nen 17: PRE + CONFIRM (dang co
 *   vi the -> khong mo them). Nen 18: cooldown. Nen 19: PRE + CONFIRM
 *   (khong mo them). Nen 20: cooldown; tick high +15s = 114 cham TP ->
 *   thoat 114, lai +12, ly do TP.
 * - Nen 21: PRE + CONFIRM, vao 110, ATR van 4 -> SL = 104, TP = 122.
 * - Nen 22: cooldown; low 106 > SL 104 -> khong thoat.
 * - Nen 23: tick low +30s = 98 <= SL 104 -> thoat o muc SL 104,
 *   lo -6, ly do SL; dong nen 99 < 100 nen khong CONFIRM them.
 * => 2 trade: (+12 TP, -6 SL); winRate 1/2 = 0,5; tong lai 12,
 *    tong lo 6 -> profitFactor = 2; von 0 -> 12 -> 6, dinh 12 ->
 *    maxDrawdown = 6; PRE = 4 (nen 15,17,19,21), CONFIRMED = 4,
 *    CANCELLED = 0.
 */

const MIN = 60_000;
const T0 = Date.UTC(2026, 10, 30, 12, 0, 0);

function bar(i: number, c: number, o: number, h: number, l: number): Candle {
  return { ts: T0 + i * MIN, o, h, l, c, v: 10, closed: true };
}

function handFixture(): Candle[] {
  const bars: Candle[] = [];
  for (let i = 0; i <= 9; i++) {
    const c = 90 + i;
    bars.push(bar(i, c, c - 1, c + 2, c - 2));
  }
  bars.push(bar(10, 100, 99, 102, 98));
  bars.push(bar(11, 101, 100, 103, 99));
  for (const i of [12, 13, 14]) bars.push(bar(i, 101, 101, 103, 99));
  bars.push(bar(15, 102, 102, 104, 100));
  for (const [i, c] of [
    [16, 104],
    [17, 106],
    [18, 108],
    [19, 110],
    [20, 112],
  ] as const) {
    bars.push(bar(i, c, c - 2, c + 2, c - 2));
  }
  bars.push(bar(21, 110, 112, 112, 108));
  bars.push(bar(22, 108, 110, 110, 106));
  bars.push(bar(23, 99, 108, 108, 98));
  return bars;
}

function priceRule(side: "BUY" | "SELL", threshold: number, op: ">=" | "<="): AlertRule {
  return {
    id: `test-${side}-${threshold}`,
    name: `Test ${side} ${threshold}`,
    enabled: true,
    symbol: "XAUUSD",
    timeframe: "M1",
    side,
    leadTimeSec: 60,
    stabilitySec: 3,
    logic: "AND",
    conditions: [{ left: "price", op, right: threshold }],
    channels: ["popup"],
    cooldownBars: 1,
  };
}

describe("Backtest — runner that FR-18", () => {
  it("emptyResult() tra ve ket qua rong hop le", () => {
    expect(emptyResult()).toEqual({
      trades: [],
      totalTrades: 0,
      winRate: 0,
      profitFactor: 0,
      maxDrawdown: 0,
      preCount: 0,
      confirmedCount: 0,
      cancelledCount: 0,
    });
  });

  it("tinh tay tren bo mau 24 nen: 2 trade (+12 TP, -6 SL), PF=2, DD=6", async () => {
    const fixture = handFixture();
    // Nen lay qua MemoryReplayProvider.history() (doc muc 10: test canh
    // bao bat buoc dung replay) roi moi dua vao runner.
    const replay = new MemoryReplayProvider(fixture, "XAUUSD");
    await replay.connect();
    const candles = await replay.history("XAUUSD", "1m", T0, T0 + 23 * MIN);
    expect(candles).toHaveLength(24);

    const runner = new BacktestRunner();
    const result = await runner.run({
      rule: priceRule("BUY", 100, ">="),
      from: T0,
      to: T0 + 23 * MIN,
      candles,
    });

    expect(result.totalTrades).toBe(2);
    expect(result.trades).toHaveLength(2);
    const [t1, t2] = result.trades as [BacktestTrade, BacktestTrade];
    expect(t1).toEqual({
      entryTs: T0 + 16 * MIN,
      exitTs: T0 + 20 * MIN + 15_000,
      entryPrice: 102,
      exitPrice: 114,
      pnl: 12,
      side: "BUY",
      exitReason: "TP",
      stopLoss: 96,
      takeProfit: 114,
    });
    expect(t2).toEqual({
      entryTs: T0 + 22 * MIN,
      exitTs: T0 + 23 * MIN + 30_000,
      entryPrice: 110,
      exitPrice: 104,
      pnl: -6,
      side: "BUY",
      exitReason: "SL",
      stopLoss: 104,
      takeProfit: 122,
    });
    expect(result.winRate).toBe(0.5);
    expect(result.profitFactor).toBe(2);
    expect(result.maxDrawdown).toBe(6);
    expect(result.preCount).toBe(4);
    expect(result.confirmedCount).toBe(4);
    expect(result.cancelledCount).toBe(0);
  });

  it("cung bo mau qua ReplayProvider (file CSV) cho cung ket qua", async () => {
    const dir = mkdtempSync(join(tmpdir(), "goldpulse-bt-"));
    try {
      const csv = [
        "ts,open,high,low,close,volume",
        ...handFixture().map((c) => `${c.ts},${c.o},${c.h},${c.l},${c.c},${c.v}`),
      ].join("\n");
      const path = join(dir, "fixture.csv");
      writeFileSync(path, csv);
      const replay = new ReplayProvider(path, "XAUUSD");
      await replay.connect();
      const candles = await replay.history("XAUUSD", "1m", T0, T0 + 23 * MIN);
      expect(candles).toHaveLength(24);
      const result = await new BacktestRunner().run({
        rule: priceRule("BUY", 100, ">="),
        from: T0,
        to: T0 + 23 * MIN,
        candles,
      });
      expect(result.totalTrades).toBe(2);
      expect(result.winRate).toBe(0.5);
      expect(result.profitFactor).toBe(2);
      expect(result.maxDrawdown).toBe(6);
      expect(result.trades[0]?.pnl).toBe(12);
      expect(result.trades[1]?.pnl).toBe(-6);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("SELL: vao khi gia <= 99, chua co ATR -> khong SL/TP, thoat END o dong nen cuoi", async () => {
    // Nen 0,2,4,6 PRE + CONFIRM (nen le cooldown); vao dau tien o dong
    // nen 0 gia 90, khong SL/TP (ATR chua warmup) -> giu toi cuoi,
    // thoat END o gia dong nen 23 = 99, pnl SELL = 90 - 99 = -9.
    const result = await new BacktestRunner().run({
      rule: priceRule("SELL", 99, "<="),
      from: T0,
      to: T0 + 23 * MIN,
      candles: handFixture(),
    });
    expect(result.totalTrades).toBe(1);
    expect(result.trades[0]).toEqual({
      entryTs: T0 + 1 * MIN,
      exitTs: T0 + 24 * MIN,
      entryPrice: 90,
      exitPrice: 99,
      pnl: -9,
      side: "SELL",
      exitReason: "END",
      stopLoss: undefined,
      takeProfit: undefined,
    });
    expect(result.winRate).toBe(0);
    expect(result.profitFactor).toBe(0);
    expect(result.maxDrawdown).toBe(9);
    expect(result.preCount).toBe(4);
    expect(result.confirmedCount).toBe(4);
    expect(result.cancelledCount).toBe(0);
  });

  it("rule tat hoac khong co nen trong khoang -> ket qua rong", async () => {
    const runner = new BacktestRunner();
    const disabled = await runner.run({
      rule: { ...priceRule("BUY", 100, ">="), enabled: false },
      from: T0,
      to: T0 + 23 * MIN,
      candles: handFixture(),
    });
    expect(disabled).toEqual(emptyResult());
    const noCandles = await runner.run({
      rule: priceRule("BUY", 100, ">="),
      from: T0 + 100 * MIN,
      to: T0 + 110 * MIN,
      candles: handFixture(),
    });
    expect(noCandles).toEqual(emptyResult());
  });

  it("khung khong ho tro / he so SL/TP khong hop le thi throw", async () => {
    const runner = new BacktestRunner();
    await expect(
      runner.run({
        rule: { ...priceRule("BUY", 100, ">="), timeframe: "M0" },
        from: T0,
        to: T0 + 23 * MIN,
        candles: handFixture(),
      }),
    ).rejects.toThrow("Khung thoi gian khong ho tro");
    await expect(
      runner.run({
        rule: priceRule("BUY", 100, ">="),
        from: T0,
        to: T0 + 23 * MIN,
        candles: handFixture(),
        slAtr: 0,
      }),
    ).rejects.toThrow("slAtr");
  });

  it("computeMetrics: khong trade -> 0; chi thang -> profitFactor Infinity", () => {
    expect(
      computeMetrics([
        { entryTs: 0, exitTs: 1, entryPrice: 100, exitPrice: 110, pnl: 10 },
        { entryTs: 2, exitTs: 3, entryPrice: 110, exitPrice: 105, pnl: -5 },
        { entryTs: 4, exitTs: 5, entryPrice: 105, exitPrice: 108, pnl: 3 },
      ]),
    ).toEqual({
      totalTrades: 3,
      winRate: 2 / 3,
      profitFactor: 13 / 5,
      maxDrawdown: 5,
    });
    expect(computeMetrics([])).toEqual({
      totalTrades: 0,
      winRate: 0,
      profitFactor: 0,
      maxDrawdown: 0,
    });
    expect(
      computeMetrics([{ entryTs: 0, exitTs: 1, entryPrice: 100, exitPrice: 110, pnl: 10 }]),
    ).toEqual({
      totalTrades: 1,
      winRate: 1,
      profitFactor: Number.POSITIVE_INFINITY,
      maxDrawdown: 0,
    });
  });
});
