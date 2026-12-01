import { describe, expect, it } from "vitest";
import { calcLot, type CalcLotArgs } from "./position-sizing.js";
import type { SymbolSpec } from "./types.js";

/** Spec XAUUSD mẫu theo ví dụ R3 §3.2. */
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

function args(overrides: Partial<CalcLotArgs> = {}): CalcLotArgs {
  return {
    equity: 10000,
    riskPct: 0.01,
    entryPrice: 3650,
    stopLoss: 3645,
    spec: XAU_SPEC,
    side: "BUY",
    ...overrides,
  };
}

describe("calcLot — ví dụ R3 §3.2", () => {
  it("equity 10000, risk 1%, entry 3650, SL 3645 → lot 0.20, riskAmount 100", () => {
    const result = calcLot(args());
    expect(result).toEqual({ ok: true, lot: 0.2, riskAmount: 100, riskPer1Lot: 500 });
  });

  it("làm tròn xuống theo step: vRaw 0.205 step 0.01 → 0.20", () => {
    // riskAmount 102.5 → vRaw = 102.5 / 500 = 0.205
    const result = calcLot(args({ equity: 10250 }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.lot).toBe(0.2);
    }
  });

  it("vRaw đúng bằng volumeMax thì được phép", () => {
    // vRaw = 0.20, volumeMax = 0.20 → pass
    const result = calcLot(args({ spec: { ...XAU_SPEC, volumeMax: 0.2 } }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.lot).toBe(0.2);
    }
  });

  it("step 0.1: vRaw 0.25 → floor 0.20", () => {
    const result = calcLot(
      args({ equity: 12500, spec: { ...XAU_SPEC, volumeStep: 0.1, volumeMin: 0.1 } }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.lot).toBe(0.2);
    }
  });
});

describe("calcLot — SL không hợp lệ → INVALID_SL", () => {
  it("BUY mà SL >= entry → reject", () => {
    expect(calcLot(args({ stopLoss: 3650 }))).toMatchObject({ ok: false, code: "INVALID_SL" });
    expect(calcLot(args({ stopLoss: 3655 }))).toMatchObject({ ok: false, code: "INVALID_SL" });
  });

  it("SELL mà SL <= entry → reject", () => {
    const sell = args({ side: "SELL", stopLoss: 3655 });
    expect(calcLot(sell).ok).toBe(true);
    expect(calcLot(args({ side: "SELL", stopLoss: 3645 }))).toMatchObject({
      ok: false,
      code: "INVALID_SL",
    });
    expect(calcLot(args({ side: "SELL", stopLoss: 3650 }))).toMatchObject({
      ok: false,
      code: "INVALID_SL",
    });
  });

  it("SL quá gần theo stopsLevel → reject", () => {
    // stopsLevel 100 point × tickSize 0.01 = khoảng cách tối thiểu 1.00
    const spec = { ...XAU_SPEC, stopsLevel: 100 };
    expect(calcLot(args({ stopLoss: 3649.5, spec }))).toMatchObject({
      ok: false,
      code: "INVALID_SL",
    });
    // Đúng bằng khoảng cách tối thiểu thì được phép.
    const okResult = calcLot(args({ stopLoss: 3649, spec }));
    expect(okResult.ok).toBe(true);
  });

  it("không truyền side thì chỉ kiểm tra khoảng cách SL", () => {
    const { side: _side, ...noSide } = args();
    expect(calcLot(noSide).ok).toBe(true);
    expect(calcLot({ ...noSide, stopLoss: 3650 })).toMatchObject({
      ok: false,
      code: "INVALID_SL",
    });
  });
});

describe("calcLot — biên lot", () => {
  it("lot dưới min → LOT_BELOW_MIN, KHÔNG làm tròn lên", () => {
    // riskAmount 5 → vRaw = 5 / 500 = 0.01... floor theo step 0.01 → 0.01 < volumeMin 0.05
    const result = calcLot(args({ equity: 500, spec: { ...XAU_SPEC, volumeMin: 0.05 } }));
    expect(result).toMatchObject({ ok: false, code: "LOT_BELOW_MIN" });
  });

  it("lot thô vượt max → LOT_ABOVE_MAX, KHÔNG clamp xuống max", () => {
    // riskAmount 100 → vRaw 0.20 > volumeMax 0.10 → reject (dù floor vẫn ra 0.10)
    const result = calcLot(args({ spec: { ...XAU_SPEC, volumeMax: 0.1 } }));
    expect(result).toMatchObject({ ok: false, code: "LOT_ABOVE_MAX" });
  });

  it("vRaw vừa vượt max một chút cũng reject", () => {
    // vRaw = 0.205 > volumeMax 0.20 → reject thay vì clamp về 0.20
    const result = calcLot(args({ equity: 10250, spec: { ...XAU_SPEC, volumeMax: 0.2 } }));
    expect(result).toMatchObject({ ok: false, code: "LOT_ABOVE_MAX" });
  });

  it("riskAmount <= 0 → LOT_BELOW_MIN", () => {
    expect(calcLot(args({ equity: 0 }))).toMatchObject({ ok: false, code: "LOT_BELOW_MIN" });
    expect(calcLot(args({ riskPct: 0 }))).toMatchObject({ ok: false, code: "LOT_BELOW_MIN" });
  });

  it("tham số spec không hợp lệ → INVALID_SL hoặc LOT_BELOW_MIN", () => {
    // entry/stop không phải số hữu hạn → INVALID_SL
    expect(calcLot(args({ entryPrice: Number.NaN }))).toMatchObject({
      ok: false,
      code: "INVALID_SL",
    });
    // tickSize/tickValue/volumeStep <= 0 → không tính được lot
    expect(calcLot(args({ spec: { ...XAU_SPEC, tickSize: 0 } }))).toMatchObject({
      ok: false,
      code: "LOT_BELOW_MIN",
    });
    expect(calcLot(args({ spec: { ...XAU_SPEC, tickValue: 0 } }))).toMatchObject({
      ok: false,
      code: "LOT_BELOW_MIN",
    });
    expect(calcLot(args({ spec: { ...XAU_SPEC, volumeStep: 0 } }))).toMatchObject({
      ok: false,
      code: "LOT_BELOW_MIN",
    });
    // tickValue vô hạn → riskPer1Lot vô hạn → không tính được lot
    expect(
      calcLot(args({ spec: { ...XAU_SPEC, tickValue: Number.POSITIVE_INFINITY } })),
    ).toMatchObject({
      ok: false,
      code: "LOT_BELOW_MIN",
    });
  });

  it("volumeStep dạng E-notation (1e-7) vẫn làm tròn đúng", () => {
    const result = calcLot(args({ spec: { ...XAU_SPEC, volumeStep: 1e-7, volumeMin: 1e-7 } }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.lot).toBe(0.2);
    }
  });
});
