import { describe, expect, it } from "vitest";
import { checkRisk, type RiskContext, type RiskIntent } from "./risk-gate.js";
import { DEFAULT_RISK_POLICY_PAPER, type SymbolSpec } from "./types.js";

const NOW_MS = Date.UTC(2026, 10, 30, 10, 0, 0);

const XAU_SPEC: SymbolSpec = {
  symbol: "XAUUSD",
  tickSize: 0.01,
  tickValue: 1,
  volumeMin: 0.01,
  volumeMax: 10,
  volumeStep: 0.01,
  digits: 2,
  stopsLevel: 0,
  contractSize: 100,
};

const INTENT: RiskIntent = {
  symbol: "XAUUSD",
  side: "BUY",
  entryPrice: 3650,
  stopLoss: 3645,
  takeProfit: 3660,
};

function validCtx(overrides: Partial<RiskContext> = {}): RiskContext {
  return {
    nowMs: NOW_MS,
    killSwitchOn: false,
    featureAllowed: true,
    featureReason: "",
    mode: "PAPER",
    liveUnlocked: false,
    marketOpen: true,
    isReliable: true,
    symbolSpec: XAU_SPEC,
    newsPausedUntilMs: null,
    openPositions: 0,
    maxOpenPositions: 3,
    pendingIntentsForSymbol: 0,
    ordersLastMinute: 0,
    dailyLossUsed: 0,
    dailyLossLimit: 200,
    equity: 10000,
    policy: DEFAULT_RISK_POLICY_PAPER,
    ...overrides,
  };
}

describe("checkRisk — PASS", () => {
  it("ngữ cảnh hợp lệ → allowed, lot 0.10, riskAmount 50, checks liệt kê đủ (D-2: paper 0,5%)", () => {
    const result = checkRisk(INTENT, validCtx());
    expect(result).toMatchObject({ outcome: "allowed", lot: 0.1, riskAmount: 50 });
    if (result.outcome === "allowed") {
      expect(result.checks.length).toBeGreaterThanOrEqual(10);
      expect(result.checks[0]).toContain("Kill switch");
    }
  });

  it("LIVE đã mở khóa → allowed", () => {
    const result = checkRisk(INTENT, validCtx({ mode: "LIVE", liveUnlocked: true }));
    expect(result.outcome).toBe("allowed");
  });
});

describe("checkRisk — thứ tự ưu tiên (R3 §3.7)", () => {
  it("kill switch thắng feature (cả hai đều lỗi → KILL_SWITCH_ON)", () => {
    const result = checkRisk(
      INTENT,
      validCtx({ killSwitchOn: true, featureAllowed: false, featureReason: "Cần Pro" }),
    );
    expect(result).toMatchObject({ outcome: "rejected", code: "KILL_SWITCH_ON" });
  });

  it("feature thắng live (feature lỗi + live chưa mở → FEATURE_NOT_ALLOWED)", () => {
    const result = checkRisk(
      INTENT,
      validCtx({
        mode: "LIVE",
        liveUnlocked: false,
        featureAllowed: false,
        featureReason: "Cần Pro",
      }),
    );
    expect(result).toMatchObject({ outcome: "rejected", code: "FEATURE_NOT_ALLOWED" });
    if (result.outcome === "rejected") {
      expect(result.reason).toBe("Cần Pro");
    }
  });

  it("live thắng market closed (live chưa mở + thị trường đóng → LIVE_NOT_UNLOCKED)", () => {
    const result = checkRisk(
      INTENT,
      validCtx({ mode: "LIVE", liveUnlocked: false, marketOpen: false }),
    );
    expect(result).toMatchObject({ outcome: "rejected", code: "LIVE_NOT_UNLOCKED" });
  });

  it("market closed thắng data unreliable", () => {
    const result = checkRisk(INTENT, validCtx({ marketOpen: false, isReliable: false }));
    expect(result).toMatchObject({ outcome: "rejected", code: "MARKET_CLOSED" });
  });

  it("data unreliable thắng NO_SYMBOL_SPEC", () => {
    const result = checkRisk(INTENT, validCtx({ isReliable: false, symbolSpec: null }));
    expect(result).toMatchObject({ outcome: "rejected", code: "DATA_NOT_RELIABLE" });
  });

  it("NO_SYMBOL_SPEC thắng SYMBOL_NOT_ALLOWED", () => {
    const result = checkRisk({ ...INTENT, symbol: "DOGEUSDT" }, validCtx({ symbolSpec: null }));
    expect(result).toMatchObject({ outcome: "rejected", code: "NO_SYMBOL_SPEC" });
  });

  it("news pause thắng MAX_POSITIONS (hoãn, không phải reject)", () => {
    const result = checkRisk(
      INTENT,
      validCtx({ newsPausedUntilMs: NOW_MS + 60_000, openPositions: 3 }),
    );
    expect(result).toMatchObject({ outcome: "deferred", code: "NEWS_PAUSE" });
  });

  it("MAX_POSITIONS thắng DAILY_LOSS_LIMIT", () => {
    const result = checkRisk(INTENT, validCtx({ openPositions: 3, dailyLossUsed: 500 }));
    expect(result).toMatchObject({ outcome: "rejected", code: "MAX_POSITIONS" });
  });

  it("DAILY_LOSS_LIMIT thắng INVALID_SL", () => {
    const result = checkRisk(
      { ...INTENT, stopLoss: 3655 },
      validCtx({ dailyLossUsed: 200, dailyLossLimit: 200 }),
    );
    expect(result).toMatchObject({ outcome: "rejected", code: "DAILY_LOSS_LIMIT" });
  });
});

describe("checkRisk — từng code reject", () => {
  it("kill switch → KILL_SWITCH_ON", () => {
    expect(checkRisk(INTENT, validCtx({ killSwitchOn: true }))).toMatchObject({
      outcome: "rejected",
      code: "KILL_SWITCH_ON",
    });
  });

  it("thiếu quyền → FEATURE_NOT_ALLOWED, reason = featureReason", () => {
    const result = checkRisk(
      INTENT,
      validCtx({ featureAllowed: false, featureReason: "Cần Pro để đặt lệnh Paper" }),
    );
    expect(result).toMatchObject({
      outcome: "rejected",
      code: "FEATURE_NOT_ALLOWED",
      reason: "Cần Pro để đặt lệnh Paper",
    });
  });

  it("LIVE chưa mở khóa → LIVE_NOT_UNLOCKED", () => {
    expect(checkRisk(INTENT, validCtx({ mode: "LIVE" }))).toMatchObject({
      outcome: "rejected",
      code: "LIVE_NOT_UNLOCKED",
    });
  });

  it("thị trường đóng → MARKET_CLOSED", () => {
    expect(checkRisk(INTENT, validCtx({ marketOpen: false }))).toMatchObject({
      outcome: "rejected",
      code: "MARKET_CLOSED",
    });
  });

  it("dữ liệu không tin cậy → DATA_NOT_RELIABLE", () => {
    expect(checkRisk(INTENT, validCtx({ isReliable: false }))).toMatchObject({
      outcome: "rejected",
      code: "DATA_NOT_RELIABLE",
    });
  });

  it("thiếu symbol spec → NO_SYMBOL_SPEC", () => {
    expect(checkRisk(INTENT, validCtx({ symbolSpec: null }))).toMatchObject({
      outcome: "rejected",
      code: "NO_SYMBOL_SPEC",
    });
  });

  it("symbol ngoài policy → SYMBOL_NOT_ALLOWED", () => {
    expect(checkRisk({ ...INTENT, symbol: "DOGEUSDT" }, validCtx())).toMatchObject({
      outcome: "rejected",
      code: "SYMBOL_NOT_ALLOWED",
    });
  });

  it("đủ vị thế → MAX_POSITIONS", () => {
    expect(checkRisk(INTENT, validCtx({ openPositions: 3 }))).toMatchObject({
      outcome: "rejected",
      code: "MAX_POSITIONS",
    });
  });

  it("đang có Intent chờ cùng symbol → MAX_PENDING_INTENTS", () => {
    expect(checkRisk(INTENT, validCtx({ pendingIntentsForSymbol: 1 }))).toMatchObject({
      outcome: "rejected",
      code: "MAX_PENDING_INTENTS",
    });
  });

  it("gửi >= 5 lệnh/phút → RATE_LIMIT", () => {
    expect(checkRisk(INTENT, validCtx({ ordersLastMinute: 5 }))).toMatchObject({
      outcome: "rejected",
      code: "RATE_LIMIT",
    });
    expect(checkRisk(INTENT, validCtx({ ordersLastMinute: 4 })).outcome).toBe("allowed");
  });

  it("chạm giới hạn lỗ ngày (>=) → DAILY_LOSS_LIMIT", () => {
    expect(checkRisk(INTENT, validCtx({ dailyLossUsed: 200, dailyLossLimit: 200 }))).toMatchObject({
      outcome: "rejected",
      code: "DAILY_LOSS_LIMIT",
    });
  });
});

describe("checkRisk — news pause → deferred (không phải rejected)", () => {
  it("trong cửa sổ tin → deferred, deferUntilMs = newsPausedUntilMs", () => {
    const until = NOW_MS + 15 * 60 * 1000;
    const result = checkRisk(INTENT, validCtx({ newsPausedUntilMs: until }));
    expect(result).toEqual({
      outcome: "deferred",
      code: "NEWS_PAUSE",
      reason: expect.stringContaining("hoãn"),
      deferUntilMs: until,
    });
  });

  it("đã qua thời điểm hết hoãn → không defer nữa", () => {
    const result = checkRisk(INTENT, validCtx({ newsPausedUntilMs: NOW_MS }));
    expect(result.outcome).toBe("allowed");
  });
});

describe("checkRisk — sizing ở bước cuối", () => {
  it("SL sai phía → INVALID_SL", () => {
    expect(checkRisk({ ...INTENT, stopLoss: 3655 }, validCtx())).toMatchObject({
      outcome: "rejected",
      code: "INVALID_SL",
    });
  });

  it("lot dưới min → LOT_BELOW_MIN", () => {
    const result = checkRisk(
      INTENT,
      validCtx({ equity: 500, symbolSpec: { ...XAU_SPEC, volumeMin: 0.05 } }),
    );
    expect(result).toMatchObject({ outcome: "rejected", code: "LOT_BELOW_MIN" });
  });

  it("lot vượt volumeMax broker → LOT_ABOVE_MAX", () => {
    const result = checkRisk(INTENT, validCtx({ symbolSpec: { ...XAU_SPEC, volumeMax: 0.05 } }));
    expect(result).toMatchObject({ outcome: "rejected", code: "LOT_ABOVE_MAX" });
  });

  it("lot vượt maxLot của policy (nhỏ hơn volumeMax broker) → LOT_ABOVE_MAX", () => {
    const result = checkRisk(
      INTENT,
      validCtx({
        policy: { ...DEFAULT_RISK_POLICY_PAPER, maxLot: 0.05 },
      }),
    );
    expect(result).toMatchObject({ outcome: "rejected", code: "LOT_ABOVE_MAX" });
  });

  it("maxLot của policy lớn hơn volumeMax broker → volumeMax broker vẫn là giới hạn", () => {
    const result = checkRisk(
      INTENT,
      validCtx({
        policy: { ...DEFAULT_RISK_POLICY_PAPER, maxLot: 50 },
        symbolSpec: { ...XAU_SPEC, volumeMax: 0.05 },
      }),
    );
    expect(result).toMatchObject({ outcome: "rejected", code: "LOT_ABOVE_MAX" });
  });

  it("maxLot của policy vừa đủ → allowed với lot theo sizing", () => {
    const result = checkRisk(
      INTENT,
      validCtx({ policy: { ...DEFAULT_RISK_POLICY_PAPER, maxLot: 0.1 } }),
    );
    expect(result).toMatchObject({ outcome: "allowed", lot: 0.1 });
  });
});

describe("checkRisk — SL null → needs-sl (nhập SL tay, GD8)", () => {
  it("ngữ cảnh hợp lệ + SL null → needs-sl (không phải rejected)", () => {
    const result = checkRisk({ ...INTENT, stopLoss: null }, validCtx());
    expect(result).toMatchObject({ outcome: "needs-sl" });
    if (result.outcome === "needs-sl") {
      expect(result.reason).toContain("Stop Loss");
    }
  });

  it("SL null nhưng kill switch đang bật → KILL_SWITCH_ON thắng needs-sl", () => {
    const result = checkRisk({ ...INTENT, stopLoss: null }, validCtx({ killSwitchOn: true }));
    expect(result).toMatchObject({ outcome: "rejected", code: "KILL_SWITCH_ON" });
  });

  it("SL null nhưng đã chạm lỗ ngày → DAILY_LOSS_LIMIT thắng needs-sl", () => {
    const result = checkRisk(
      { ...INTENT, stopLoss: null },
      validCtx({ dailyLossUsed: 250, dailyLossLimit: 200 }),
    );
    expect(result).toMatchObject({ outcome: "rejected", code: "DAILY_LOSS_LIMIT" });
  });

  it("nhập SL tay hợp lệ rồi chạy lại gate → allowed với lot đã tính", () => {
    const first = checkRisk({ ...INTENT, stopLoss: null }, validCtx());
    expect(first.outcome).toBe("needs-sl");
    const second = checkRisk({ ...INTENT, stopLoss: 3645 }, validCtx());
    expect(second).toMatchObject({ outcome: "allowed", lot: 0.1, riskAmount: 50 });
  });

  it("nhập SL tay sai phía rồi chạy lại gate → INVALID_SL", () => {
    const result = checkRisk({ ...INTENT, stopLoss: 3655 }, validCtx());
    expect(result).toMatchObject({ outcome: "rejected", code: "INVALID_SL" });
  });
});
