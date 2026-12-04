import { describe, expect, it } from "vitest";
import { toCSV } from "./csv.js";
import type { BacktestResult } from "./runner.js";

const SAMPLE: BacktestResult = {
  trades: [
    {
      entryTs: 1000,
      exitTs: 2000,
      entryPrice: 102,
      exitPrice: 114,
      pnl: 12,
      side: "BUY",
      exitReason: "TP",
      stopLoss: 96,
      takeProfit: 114,
      ambiguous: false,
    },
    {
      entryTs: 3000,
      exitTs: 4000,
      entryPrice: 110,
      exitPrice: 104,
      pnl: -6,
      side: "BUY",
      exitReason: "SL",
      stopLoss: 104,
      takeProfit: 122,
      ambiguous: true,
    },
  ],
  totalTrades: 2,
  winRate: 0.5,
  profitFactor: 2,
  maxDrawdown: 6,
  preCount: 4,
  confirmedCount: 4,
  cancelledCount: 0,
  ambiguousCount: 1,
  unfilledCount: 0,
  costModel: { spread: null, slippage: 0.1, feePerTrade: 5, version: "v11.5.0" },
};

describe("Xuat CSV — FR-18", () => {
  it("toCSV khop noi dung result (tom tat + bang trade + disclaimer)", () => {
    const csv = toCSV(SAMPLE, "Xu hướng + Động lượng (MUA)");
    const lines = csv.trimEnd().split("\n");
    expect(lines[0]).toBe("metric,value");
    const summary = new Map(
      lines.slice(1, 16).map((l) => {
        const i = l.indexOf(",");
        return [l.slice(0, i), l.slice(i + 1)] as [string, string];
      }),
    );
    expect(summary.get("rule")).toBe("Xu hướng + Động lượng (MUA)");
    expect(summary.get("total_trades")).toBe("2");
    expect(summary.get("win_rate")).toBe("0.5");
    expect(summary.get("profit_factor")).toBe("2");
    expect(summary.get("max_drawdown")).toBe("6");
    expect(summary.get("pre_count")).toBe("4");
    expect(summary.get("confirmed_count")).toBe("4");
    expect(summary.get("cancelled_count")).toBe("0");
    expect(summary.get("ambiguous_count")).toBe("1");
    expect(summary.get("unfilled_confirmed_count")).toBe("0");
    expect(summary.get("cost_model_version")).toBe("v11.5.0");
    expect(summary.get("cost_spread")).toBe("— (không có dữ liệu spread)");
    expect(summary.get("cost_slippage")).toBe("0.1");
    expect(summary.get("cost_fee_per_trade")).toBe("5");
    expect(summary.get("note")).toBe("Không phải khuyến nghị đầu tư.");
    expect(lines[16]).toBe("");
    expect(lines[17]).toBe(
      "entry_ts,exit_ts,entry_price,exit_price,pnl,side,exit_reason,stop_loss,take_profit,ambiguous",
    );
    expect(lines[18]).toBe("1000,2000,102,114,12,BUY,TP,96,114,false");
    expect(lines[19]).toBe("3000,4000,110,104,-6,BUY,SL,104,122,true");
    expect(lines).toHaveLength(20);
  });

  it("ket qua rong -> chi co tom tat, khong co dong trade", () => {
    const csv = toCSV(
      {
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
        costModel: { spread: null, slippage: 0, feePerTrade: 0, version: "v11.5.0" },
      },
      "Test",
    );
    expect(csv).toContain("total_trades,0");
    expect(csv).toContain("cost_model_version,v11.5.0");
    expect(csv).toContain("Không phải khuyến nghị đầu tư.");
    expect(csv.trimEnd().split("\n")).toHaveLength(18);
  });

  it("ten rule chua dau phay / ngoac kep duoc escape dung CSV", () => {
    const csv = toCSV(SAMPLE, 'Rule "A", test');
    expect(csv).toContain('rule,"Rule ""A"", test"');
  });

  it("profitFactor Infinity duoc ghi dung chu", () => {
    const csv = toCSV({ ...SAMPLE, profitFactor: Number.POSITIVE_INFINITY });
    expect(csv).toContain("profit_factor,Infinity");
  });
});
