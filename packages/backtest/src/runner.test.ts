import { describe, expect, it } from "vitest";
import { BacktestRunnerStub, emptyResult } from "./runner.js";

describe("Backtest — stub Giai doan 0", () => {
  it("emptyResult() tra ve ket qua rong hop le", () => {
    expect(emptyResult()).toEqual({
      trades: [],
      totalTrades: 0,
      winRate: 0,
      profitFactor: 0,
      maxDrawdown: 0,
    });
  });

  it("run() nem loi 'not implemented in Phase 0'", async () => {
    const runner = new BacktestRunnerStub();
    const rule = {
      id: "alr_001",
      name: "Test",
      enabled: true,
      symbol: "XAUUSD",
      timeframe: "M9",
      side: "BUY" as const,
      leadTimeSec: 60,
      stabilitySec: 3,
      logic: "AND" as const,
      conditions: [],
      channels: ["popup" as const],
      cooldownBars: 1,
    };
    await expect(runner.run({ rule, from: 0, to: 1 })).rejects.toThrow(
      "not implemented in Phase 0",
    );
  });
});
