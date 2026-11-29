import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { createTrendMomentumRules } from "@goldpulse/alerts";
import type { AlertRule } from "@goldpulse/alerts";
import { BacktestRunner } from "./runner.js";
import { ReplayProvider } from "../../providers/src/replay.js";

/**
 * Smoke test tren du lieu demo that (fixtures/xauusd_m1_1day.csv,
 * XAUUSD M1, 1440 nen, 27/11/2026) — chi assert bat bien cau truc,
 * KHONG pin so trade cu the (so do phu thuoc du lieu mau + engine):
 * - Rule 3 dieu kien (preset bo dieu kien RSI cross) phai ban duoc
 *   tren du lieu that — chung minh runner chay duoc chi bao that,
 *   khong chi rule gia o bo mau tinh tay.
 * - Preset day du "Xu huong + Dong luong" chay khong loi; tren ngay
 *   demo nay no cho 0 trade (dieu kien RSI cat MA chi xay ra 1 lan
 *   ca ngay va khong trung luc 3 dieu kien kia cung thoa) — ket qua
 *   0 la trung thuc, khong phai loi runner (xem ADR-0018 muc 6).
 */
function threeConditionRule(): AlertRule {
  return {
    id: "smoke-ema-st-adx",
    name: "Smoke EMA + SuperTrend + ADX",
    enabled: true,
    symbol: "XAUUSD",
    timeframe: "M1",
    side: "BUY",
    leadTimeSec: 60,
    stabilitySec: 3,
    logic: "AND",
    conditions: [
      { left: "ema-cloud.fast", op: ">", right: "ema-cloud.slow" },
      { left: "supertrend.dir", op: "==", right: 1 },
      { left: "adx.adx", op: ">", right: 20 },
    ],
    channels: ["popup"],
    cooldownBars: 1,
  };
}

describe("Backtest — smoke tren du lieu demo 1 ngay", () => {
  it("rule chi bao that ban duoc; preset chay khong loi", async () => {
    const path = fileURLToPath(new URL("../../../fixtures/xauusd_m1_1day.csv", import.meta.url));
    const replay = new ReplayProvider(path, "XAUUSD");
    await replay.connect();
    const candles = await replay.history("XAUUSD", "1m", 0, Number.MAX_SAFE_INTEGER);
    expect(candles.length).toBe(1440);
    const from = candles[0]?.ts ?? 0;
    const to = candles[candles.length - 1]?.ts ?? 0;
    const runner = new BacktestRunner();

    const r = await runner.run({ rule: threeConditionRule(), from, to, candles });
    expect(r.totalTrades).toBe(r.trades.length);
    expect(r.totalTrades).toBeGreaterThan(0);
    expect(r.preCount).toBeGreaterThanOrEqual(r.confirmedCount);
    expect(r.winRate).toBeGreaterThanOrEqual(0);
    expect(r.winRate).toBeLessThanOrEqual(1);
    expect(r.profitFactor).toBeGreaterThanOrEqual(0);
    expect(r.maxDrawdown).toBeGreaterThanOrEqual(0);
    for (const t of r.trades) {
      expect(t.exitTs).toBeGreaterThanOrEqual(t.entryTs);
      expect(t.exitReason).toMatch(/^(SL|TP|END)$/);
    }

    const preset = (createTrendMomentumRules("XAUUSD", "M1")[0] ?? null) as AlertRule | null;
    expect(preset).not.toBeNull();
    if (preset) {
      const pr = await runner.run({ rule: preset, from, to, candles });
      expect(pr.totalTrades).toBe(pr.trades.length);
      expect(pr.winRate).toBeGreaterThanOrEqual(0);
      expect(pr.winRate).toBeLessThanOrEqual(1);
    }
  }, 60000);
});
