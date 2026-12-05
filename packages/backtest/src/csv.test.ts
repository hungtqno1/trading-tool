import { describe, expect, it } from "vitest";
import { computeK1Metrics } from "./metrics.js";
import { buildThreeSegmentReport, splitSegments } from "./splits.js";
import { toCSV, toDecisionCSV } from "./csv.js";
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
  fillModelVersion: "v11.5.0",
  dataFingerprint: "aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899",
  configFingerprint: "11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff",
  splitRatios: { train: 0.6, validation: 0.2, oos: 0.2 },
  assumptionLines: [
    "Spread: — (không có dữ liệu spread)",
    "Chưa mô hình hóa funding/overnight",
    "Chia 3 đoạn: train 60% / validation 20% / OOS 20%.",
  ],
};

describe("Xuat CSV — FR-18", () => {
  it("toCSV khop noi dung result (tom tat + bang trade + disclaimer)", () => {
    const csv = toCSV(SAMPLE, "Xu hướng + Động lượng (MUA)");
    const lines = csv.trimEnd().split("\n");
    expect(lines[0]).toBe("metric,value");
    const summary = new Map(
      lines.slice(1, 25).map((l) => {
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
    // Hop gia dinh day du (L-01 QC PR1): fill + fingerprint + ti le chia.
    expect(summary.get("fill_model_version")).toBe("v11.5.0");
    expect(summary.get("data_fingerprint")).toBe(
      "aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899",
    );
    expect(summary.get("config_fingerprint")).toBe(
      "11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff",
    );
    expect(summary.get("split_train_pct")).toBe("60");
    expect(summary.get("split_validation_pct")).toBe("20");
    expect(summary.get("split_oos_pct")).toBe("20");
    expect(summary.get("assumption_1")).toBe("Spread: — (không có dữ liệu spread)");
    expect(summary.get("assumption_2")).toBe("Chưa mô hình hóa funding/overnight");
    expect(summary.get("assumption_3")).toBe("Chia 3 đoạn: train 60% / validation 20% / OOS 20%.");
    expect(summary.get("note")).toBe("Không phải khuyến nghị đầu tư.");
    expect(lines[25]).toBe("");
    expect(lines[26]).toBe(
      "entry_ts,exit_ts,entry_price,exit_price,pnl,side,exit_reason,stop_loss,take_profit,ambiguous",
    );
    expect(lines[27]).toBe("1000,2000,102,114,12,BUY,TP,96,114,false");
    expect(lines[28]).toBe("3000,4000,110,104,-6,BUY,SL,104,122,true");
    expect(lines).toHaveLength(29);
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
        fillModelVersion: "v11.5.0",
        dataFingerprint: null,
        configFingerprint: null,
        splitRatios: null,
        assumptionLines: [],
      },
      "Test",
    );
    expect(csv).toContain("total_trades,0");
    expect(csv).toContain("cost_model_version,v11.5.0");
    expect(csv).toContain("fill_model_version,v11.5.0");
    expect(csv).toContain("data_fingerprint,—");
    expect(csv).toContain("split_train_pct,—");
    expect(csv).toContain("Không phải khuyến nghị đầu tư.");
    expect(csv.trimEnd().split("\n")).toHaveLength(24);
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

describe("Xuat CSV backtest quyet dinh — V11-5 buoc 9", () => {
  it("toDecisionCSV: tom tat + bang trade + hop gia dinh day du", () => {
    const csv = toDecisionCSV(
      {
        trades: [
          {
            entryTs: 1000,
            exitTs: 2000,
            entryPrice: 2000,
            exitPrice: 2010,
            pnl: 10,
            side: "BUY",
            exitReason: "TP",
            stopLoss: 1990,
            takeProfit: 2010,
            ambiguous: false,
            decisionId: "dec-XAUUSD-1000-BUY",
            planId: "plan-dec-XAUUSD-1000-BUY",
            size: 0.1,
            pnlMoney: 100,
            pnlR: 2,
            costs: { spread: 0, slippage: 0, fee: 0 },
            sizeMissingReason: null,
          },
        ],
        decisionEvents: [],
        metrics: computeK1Metrics(
          [
            {
              entryTs: 1000,
              exitTs: 2000,
              pnl: 10,
              pnlMoney: 100,
              pnlR: 2,
              ambiguous: false,
            },
          ],
          { equity0: 10_000 },
        ),
        segments: buildThreeSegmentReport(
          [
            {
              entryTs: 1000,
              exitTs: 2000,
              pnl: 10,
              pnlMoney: 100,
              pnlR: 2,
              ambiguous: false,
            },
          ],
          splitSegments(
            Array.from({ length: 700 }, (_, i) => ({
              ts: i * 60_000,
              o: 2000,
              h: 2001,
              l: 1999,
              c: 2000,
              v: 0,
              closed: true,
            })),
            { train: 0.6, validation: 0.2, oos: 0.2 },
          ),
          { equity0: 10_000 },
        ),
        preCount: 1,
        confirmedCount: 1,
        cancelledCount: 0,
        ambiguousCount: 0,
        unfilledCount: 0,
        sizeRejectedCount: 0,
        costModel: { spread: null, slippage: 0, feePerTrade: 0, version: "v11.5.0" },
        strategyVersion: "v1.2.0",
        fillModelVersion: "v11.5.0",
        dataFingerprint: "dd".repeat(32),
        configFingerprint: "ee".repeat(32),
        splitRatios: { train: 0.6, validation: 0.2, oos: 0.2 },
        assumptionLines: [
          "Spread: — (không có dữ liệu spread)",
          "Chưa mô hình hóa funding/overnight",
          "Chia 3 đoạn: train 60% / validation 20% / OOS 20%.",
        ],
        note: "Backtest đánh giá quyết định tại nến đóng; không mô phỏng PRE trong nến.",
      },
      "XAUUSD M5",
    );
    expect(csv).toContain("label,XAUUSD M5");
    expect(csv).toContain("strategy_version,v1.2.0");
    expect(csv).toContain("total_trades,1");
    expect(csv).toContain("fill_model_version,v11.5.0");
    expect(csv).toContain(`data_fingerprint,${"dd".repeat(32)}`);
    expect(csv).toContain("split_train_pct,60");
    expect(csv).toContain("assumption_2,Chưa mô hình hóa funding/overnight");
    expect(csv).toContain("note,Không phải khuyến nghị đầu tư.");
    expect(csv).toContain(
      "entry_ts,exit_ts,entry_price,exit_price,pnl,pnl_money,pnl_r,side,exit_reason,stop_loss,take_profit,size,decision_id,ambiguous",
    );
    expect(csv).toContain(
      "1000,2000,2000,2010,10,100,2,BUY,TP,1990,2010,0.1,dec-XAUUSD-1000-BUY,false",
    );
  });
});
