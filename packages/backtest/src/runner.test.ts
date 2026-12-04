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
 * - Nen 15: PRE o +30s, CONFIRM o dong nen, vao o gia MO nen 16 =
 *   102 (TC-21: khong khop nguoc o gia dong nen xac nhan), ATR = 4 ->
 *   SL = 102 - 1,5*4 = 96, TP = 102 + 3*4 = 114.
 * - Nen 16: cooldown (khong danh gia). Nen 17: PRE + CONFIRM (dang co
 *   vi the -> khong mo them). Nen 18: cooldown. Nen 19: PRE + CONFIRM
 *   (khong mo them). Nen 20: cooldown; high 114 >= TP -> thoat TP
 *   114 o GIO DONG nen 20 (TC-22: danh gia theo H/L nen, khong theo
 *   tick mo phong), lai +12, ly do TP, ambiguous = false.
 * - Nen 21: PRE + CONFIRM, vao o gia MO nen 22 = 110, ATR van 4 ->
 *   SL = 104, TP = 122.
 * - Nen 22: cooldown; low 106 > SL 104 -> khong thoat.
 * - Nen 23: low 98 <= SL 104, high 108 < TP 122 -> thoat o muc SL
 *   104 o GIO DONG nen 23, lo -6, ly do SL, ambiguous = false; dong
 *   nen 99 < 100 nen khong CONFIRM them.
 * => 2 trade: (+12 TP, -6 SL); winRate 1/2 = 0,5; tong lai 12,
 *    tong lo 6 -> profitFactor = 2; von 0 -> 12 -> 6, dinh 12 ->
 *    maxDrawdown = 6; PRE = 4 (nen 15,17,19,21), CONFIRMED = 4,
 *    CANCELLED = 0; ambiguousCount = 0, unfilledCount = 0.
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
      ambiguousCount: 0,
      unfilledCount: 0,
      costModel: {
        spread: null,
        slippage: 0,
        feePerTrade: 0,
        version: "v11.5.0",
      },
      fillModelVersion: "v11.5.0",
      dataFingerprint: null,
      configFingerprint: null,
      splitRatios: null,
      assumptionLines: [
        "Spread: — (không có dữ liệu spread)",
        "Slippage: 0 USD",
        "Fee: 0 USD/vòng",
        "Model v11.5.0",
        "Chưa mô hình hóa funding/overnight",
        "Chi phí là ước tính khi chưa có dữ liệu thực",
        "Chi phí = 0 theo giả định hiện tại (chưa có dữ liệu spread thực, slippage 0, phí 0)",
      ],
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
      exitTs: T0 + 21 * MIN,
      entryPrice: 102,
      exitPrice: 114,
      pnl: 12,
      side: "BUY",
      exitReason: "TP",
      stopLoss: 96,
      takeProfit: 114,
      ambiguous: false,
    });
    expect(t2).toEqual({
      entryTs: T0 + 22 * MIN,
      exitTs: T0 + 24 * MIN,
      entryPrice: 110,
      exitPrice: 104,
      pnl: -6,
      side: "BUY",
      exitReason: "SL",
      stopLoss: 104,
      takeProfit: 122,
      ambiguous: false,
    });
    expect(result.winRate).toBe(0.5);
    expect(result.profitFactor).toBe(2);
    expect(result.maxDrawdown).toBe(6);
    expect(result.preCount).toBe(4);
    expect(result.confirmedCount).toBe(4);
    expect(result.cancelledCount).toBe(0);
    expect(result.ambiguousCount).toBe(0);
    expect(result.unfilledCount).toBe(0);
    expect(result.costModel).toEqual({
      spread: null,
      slippage: 0,
      feePerTrade: 0,
      version: "v11.5.0",
    });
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
      ambiguous: false,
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
        { entryTs: 0, exitTs: 1, entryPrice: 100, exitPrice: 110, pnl: 10, ambiguous: false },
        { entryTs: 2, exitTs: 3, entryPrice: 110, exitPrice: 105, pnl: -5, ambiguous: false },
        { entryTs: 4, exitTs: 5, entryPrice: 105, exitPrice: 108, pnl: 3, ambiguous: true },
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
      computeMetrics([
        { entryTs: 0, exitTs: 1, entryPrice: 100, exitPrice: 110, pnl: 10, ambiguous: false },
      ]),
    ).toEqual({
      totalTrades: 1,
      winRate: 1,
      profitFactor: Number.POSITIVE_INFINITY,
      maxDrawdown: 0,
    });
  });

  it("TC-21: vao o gia MO nen sau (gap) — khong khop nguoc gia dong nen xac nhan", async () => {
    // Nen 0..13: dong 90..96,5 (khong tick nao >= 100). Nen 14:
    // o 100, h 102, l 100, c 101 -> PRE + CONFIRM o dong nen. Nen 15
    // mo gap len 104 (khac gia dong nen xac nhan 101) -> entry = 104.
    // ATR: 14 TR dau = 2, TR nen 14 = 5,5 -> ATR Wilder = 2,25 ->
    // SL = 101 - 3,375 = 97,625, TP = 101 + 6,75 = 107,75. Nen 15
    // (cooldown) khong cham SL/TP -> thoat END o dong 105, pnl +1.
    const bars: Candle[] = [];
    for (let i = 0; i <= 13; i++) {
      const c = 90 + i * 0.5;
      bars.push(bar(i, c, c - 0.5, c + 1, c - 1));
    }
    bars.push(bar(14, 101, 100, 102, 100));
    bars.push(bar(15, 105, 104, 106, 103));
    const result = await new BacktestRunner().run({
      rule: priceRule("BUY", 100, ">="),
      from: T0,
      to: T0 + 15 * MIN,
      candles: bars,
    });
    expect(result.totalTrades).toBe(1);
    expect(result.trades[0]).toEqual({
      entryTs: T0 + 15 * MIN,
      exitTs: T0 + 16 * MIN,
      entryPrice: 104,
      exitPrice: 105,
      pnl: 1,
      side: "BUY",
      exitReason: "END",
      stopLoss: 97.625,
      takeProfit: 107.75,
      ambiguous: false,
    });
    expect(result.preCount).toBe(1);
    expect(result.confirmedCount).toBe(1);
    expect(result.unfilledCount).toBe(0);
  });

  it("TC-21: tin hieu o nen cuoi cung -> khong mo lenh, dem unfilledCount", async () => {
    // Chi lay toi nen 15 (nen CONFIRM): khong co nen 16 de khop.
    const result = await new BacktestRunner().run({
      rule: priceRule("BUY", 100, ">="),
      from: T0,
      to: T0 + 15 * MIN,
      candles: handFixture(),
    });
    expect(result.totalTrades).toBe(0);
    expect(result.trades).toHaveLength(0);
    expect(result.confirmedCount).toBe(1);
    expect(result.unfilledCount).toBe(1);
    expect(result.ambiguousCount).toBe(0);
  });

  it("TC-22 BUY: 1 nen cham ca SL lan TP -> thoat SL + ambiguous = true", async () => {
    // Nen 15 CONFIRM nhu bo mau tinh tay (vao o mo nen 16 = 110,
    // SL 96, TP 114). Nen 16: o 110, h 115, l 95, c 98 -> low 95 <=
    // SL 96 VA high 115 >= TP 114 trong cung 1 nen -> thoat SL 96,
    // ambiguous = true (khong chon TP co loi). Nen 16 khong PRE
    // (tick low pha on dinh) va nen 17..19 deu < 100 nen khong co
    // CONFIRM them.
    const bars = handFixture().slice(0, 16);
    bars.push(bar(16, 98, 110, 115, 95));
    for (const [i, c] of [
      [17, 97],
      [18, 96],
      [19, 95],
    ] as const) {
      bars.push(bar(i, c, c - 1, c + 1, c - 1));
    }
    const result = await new BacktestRunner().run({
      rule: priceRule("BUY", 100, ">="),
      from: T0,
      to: T0 + 19 * MIN,
      candles: bars,
    });
    expect(result.totalTrades).toBe(1);
    expect(result.trades[0]).toEqual({
      entryTs: T0 + 16 * MIN,
      exitTs: T0 + 17 * MIN,
      entryPrice: 110,
      exitPrice: 96,
      pnl: -14,
      side: "BUY",
      exitReason: "SL",
      stopLoss: 96,
      takeProfit: 114,
      ambiguous: true,
    });
    expect(result.ambiguousCount).toBe(1);
    expect(result.unfilledCount).toBe(0);
    expect(result.preCount).toBe(1);
    expect(result.confirmedCount).toBe(1);
  });

  it("TC-22 SELL: 1 nen cham ca SL lan TP -> thoat SL + ambiguous = true", async () => {
    // Nen 0..12: dong 112..100 (khong tick nao <= 99 qua 3 tick lien
    // tiep). Nen 13: c 100 (khong PRE). Nen 14: o 99, h 99, l 98,
    // c 98 -> PRE + CONFIRM o dong nen; ATR = 2 -> SL = 101,
    // TP = 92. Nen 15: o 95, h 102, l 90, c 97 -> high 102 >= SL
    // 101 VA low 90 <= TP 92 -> thoat SL 101, ambiguous = true.
    // Nen 15 khong PRE (tick high pha on dinh) nen chi 1 lenh.
    const bars: Candle[] = [];
    for (let i = 0; i <= 12; i++) {
      const c = 112 - i;
      bars.push(bar(i, c, c + 1, c + 1, c - 1));
    }
    bars.push(bar(13, 100, 101, 102, 100));
    bars.push(bar(14, 98, 99, 99, 98));
    bars.push(bar(15, 97, 95, 102, 90));
    const result = await new BacktestRunner().run({
      rule: priceRule("SELL", 99, "<="),
      from: T0,
      to: T0 + 15 * MIN,
      candles: bars,
    });
    expect(result.totalTrades).toBe(1);
    expect(result.trades[0]).toEqual({
      entryTs: T0 + 15 * MIN,
      exitTs: T0 + 16 * MIN,
      entryPrice: 95,
      exitPrice: 101,
      pnl: -6,
      side: "SELL",
      exitReason: "SL",
      stopLoss: 101,
      takeProfit: 92,
      ambiguous: true,
    });
    expect(result.ambiguousCount).toBe(1);
    expect(result.unfilledCount).toBe(0);
    expect(result.preCount).toBe(1);
    expect(result.confirmedCount).toBe(1);
  });

  it("fingerprint + ti le chia (L-02 QC PR2): cung du lieu -> cung fingerprint; doi 1 nen / doi ti le -> khac", async () => {
    const fixture = handFixture();
    const rule = priceRule("BUY", 100, ">=");
    const run = (
      candles: typeof fixture,
      splitRatios?: { train: number; validation: number; oos: number },
    ) =>
      new BacktestRunner().run({
        rule,
        from: T0,
        to: T0 + 23 * MIN,
        candles,
        ...(splitRatios !== undefined ? { splitRatios } : {}),
      });
    const r1 = await run(fixture);
    const r2 = await run(fixture);
    expect(r1.dataFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(r1.configFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(r1.dataFingerprint).toBe(r2.dataFingerprint);
    expect(r1.configFingerprint).toBe(r2.configFingerprint);
    expect(r1.fillModelVersion).toBe("v11.5.0");
    // Mac dinh 60/20/20 (O-V11-5-2) + ghi vao bao cao.
    expect(r1.splitRatios).toEqual({ train: 0.6, validation: 0.2, oos: 0.2 });
    // Hop gia dinh day du (L-01 QC PR1).
    expect(r1.assumptionLines).toContain("Chưa mô hình hóa funding/overnight");
    expect(r1.assumptionLines).toContain("Chia 3 đoạn: train 60% / validation 20% / OOS 20%.");
    expect(r1.assumptionLines.some((l) => l.includes("Mô hình khớp lệnh v11.5.0"))).toBe(true);
    // Doi 1 nen -> dataFingerprint khac (config khong doi).
    const changed = fixture.map((c, i) => (i === 5 ? { ...c, c: c.c + 1 } : c));
    const r3 = await run(changed);
    expect(r3.dataFingerprint).not.toBe(r1.dataFingerprint);
    expect(r3.configFingerprint).toBe(r1.configFingerprint);
    // Doi ti le chia -> configFingerprint khac (data khong doi).
    const r4 = await run(fixture, { train: 0.5, validation: 0.25, oos: 0.25 });
    expect(r4.configFingerprint).not.toBe(r1.configFingerprint);
    expect(r4.dataFingerprint).toBe(r1.dataFingerprint);
    expect(r4.splitRatios).toEqual({ train: 0.5, validation: 0.25, oos: 0.25 });
    expect(r4.assumptionLines).toContain("Chia 3 đoạn: train 50% / validation 25% / OOS 25%.");
  });
});
