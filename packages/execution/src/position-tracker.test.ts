import { describe, expect, it } from "vitest";
import type { SymbolSpec } from "@goldpulse/risk";
import { PositionTracker } from "./position-tracker.js";
import type { ExecutionIntent, Position } from "./types.js";

/** XAUUSD: tickSize 0.01, tickValue 1 USD/lot/tick — 1 USD gia x 0.2 lot = 20 USD. */
function xauSpec(): SymbolSpec {
  return {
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
}

function intent(overrides: Partial<ExecutionIntent> = {}): ExecutionIntent {
  return {
    id: "gp-1-1",
    ruleId: "r1",
    alertEventId: null,
    symbol: "XAUUSD",
    side: "BUY",
    mode: "PAPER",
    state: "FILLED",
    entryPrice: 3650,
    stopLoss: 3645,
    takeProfit: 3660,
    lot: 0.2,
    riskAmount: 100,
    riskPct: 0.01,
    retcode: 10009,
    brokerTicket: "paper-t1",
    fillPrice: 3650,
    rejectCode: null,
    rejectReason: null,
    isPaper: true,
    isAdminTest: false,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe("PositionTracker", () => {
  it("openFromFill: profit ban dau 0, magic GoldPulse, isPaper theo intent", () => {
    const tracker = new PositionTracker(() => xauSpec());
    const pos = tracker.openFromFill(intent(), {
      ticket: "paper-t1",
      fillPrice: 3650,
      filledAtMs: 2000,
    });
    expect(pos).toMatchObject({
      ticket: "paper-t1",
      clientOrderId: "gp-1-1",
      symbol: "XAUUSD",
      side: "BUY",
      volume: 0.2,
      priceOpen: 3650,
      priceCurrent: 3650,
      profit: 0,
      magic: 20261130,
      isPaper: true,
      isExternal: false,
      openedAt: 2000,
      closedAt: null,
    });
    expect(tracker.getOpen()).toHaveLength(1);
  });

  it("PnL BUY: gia len 1 USD x 0.2 lot = +20 USD; gia xuong 1 USD = -20 USD", () => {
    const tracker = new PositionTracker(() => xauSpec());
    tracker.openFromFill(intent(), { ticket: "paper-t1", fillPrice: 3650, filledAtMs: 2000 });
    tracker.updatePrice("XAUUSD", 3651);
    expect(tracker.getOpen()[0]?.profit).toBeCloseTo(20, 10);
    tracker.updatePrice("XAUUSD", 3649);
    expect(tracker.getOpen()[0]?.profit).toBeCloseTo(-20, 10);
  });

  it("PnL SELL nguoc dau BUY", () => {
    const tracker = new PositionTracker(() => xauSpec());
    tracker.openFromFill(intent({ side: "SELL", id: "gp-2-1" }), {
      ticket: "paper-t2",
      fillPrice: 3650,
      filledAtMs: 2000,
    });
    tracker.updatePrice("XAUUSD", 3649);
    expect(tracker.getOpen()[0]?.profit).toBeCloseTo(20, 10);
    tracker.updatePrice("XAUUSD", 3651);
    expect(tracker.getOpen()[0]?.profit).toBeCloseTo(-20, 10);
  });

  it("updatePrice chi anh huong dung symbol; khong co spec thi giu profit cu", () => {
    const tracker = new PositionTracker((symbol) => (symbol === "XAUUSD" ? xauSpec() : null));
    tracker.openFromFill(intent(), { ticket: "paper-t1", fillPrice: 3650, filledAtMs: 2000 });
    tracker.updatePrice("BTCUSDT", 97000);
    expect(tracker.getOpen()[0]?.priceCurrent).toBe(3650);
    tracker.updatePrice("XAUUSD", 3651);
    expect(tracker.getOpen()[0]?.profit).toBeCloseTo(20, 10);
  });

  it("close: tra position da dong + journalTrade co pnl va pnlR dung", () => {
    const tracker = new PositionTracker(() => xauSpec());
    tracker.openFromFill(intent({ riskAmount: 100 }), {
      ticket: "paper-t1",
      fillPrice: 3650,
      filledAtMs: 2000,
    });
    tracker.updatePrice("XAUUSD", 3651);
    const closed = tracker.close("paper-t1", 3652, 5000);
    expect(closed).not.toBeNull();
    expect(closed?.position.closedAt).toBe(5000);
    expect(closed?.position.profit).toBeCloseTo(40, 10);
    expect(closed?.journalTrade).toMatchObject({
      clientOrderId: "gp-1-1",
      ticket: "paper-t1",
      symbol: "XAUUSD",
      side: "BUY",
      entryTs: 2000,
      exitTs: 5000,
      entryPrice: 3650,
      exitPrice: 3652,
      volume: 0.2,
      pnl: 40,
      pnlR: 0.4,
      fees: 0,
      isPaper: true,
      isAdminTest: false,
      ruleId: "r1",
    });
    expect(tracker.getOpen()).toHaveLength(0);
    expect(tracker.getClosed()).toHaveLength(1);
  });

  it("close: riskAmount null/0 -> pnlR null; close ticket la -> null", () => {
    const tracker = new PositionTracker(() => xauSpec());
    tracker.openFromFill(intent({ riskAmount: null }), {
      ticket: "paper-t1",
      fillPrice: 3650,
      filledAtMs: 2000,
    });
    expect(tracker.close("paper-t1", 3651, 5000)?.journalTrade.pnlR).toBeNull();
    expect(tracker.close("paper-khong-co", 3651, 5000)).toBeNull();
  });

  it("getOpen loc theo symbol; mo 2 lan cung ticket hoac lot null thi throw", () => {
    const tracker = new PositionTracker(() => xauSpec());
    tracker.openFromFill(intent(), { ticket: "paper-t1", fillPrice: 3650, filledAtMs: 2000 });
    tracker.openFromFill(intent({ id: "gp-3-1", symbol: "BTCUSDT" }), {
      ticket: "paper-t3",
      fillPrice: 97000,
      filledAtMs: 2000,
    });
    expect(tracker.getOpen("XAUUSD")).toHaveLength(1);
    expect(tracker.getOpen()).toHaveLength(2);
    expect(() =>
      tracker.openFromFill(intent(), { ticket: "paper-t1", fillPrice: 3650, filledAtMs: 3000 }),
    ).toThrow("đã tồn tại");
    expect(() =>
      tracker.openFromFill(intent({ lot: null, id: "gp-4-1" }), {
        ticket: "paper-t4",
        fillPrice: 3650,
        filledAtMs: 3000,
      }),
    ).toThrow("lot chưa có");
  });
});

describe("restorePosition — khoi phuc vi the mo tu DB (GD8 NFR-E07)", () => {
  it("khoi phuc vi the mo + close sau do dung meta de tinh pnlR", () => {
    const tracker = new PositionTracker((s) => (s === "XAUUSD" ? xauSpec() : null));
    const open: Position = {
      ticket: "paper-t1",
      clientOrderId: "gp-1-1",
      symbol: "XAUUSD",
      side: "BUY",
      volume: 0.2,
      priceOpen: 3650,
      priceCurrent: 3652,
      stopLoss: 3645,
      takeProfit: 3660,
      profit: 40,
      magic: 20261130,
      isPaper: true,
      isExternal: false,
      openedAt: 1000,
      closedAt: null,
      updatedAt: 1000,
    };
    const restored = tracker.restorePosition(open, {
      riskAmount: 100,
      isAdminTest: false,
      ruleId: "rule-1",
    });
    expect(restored.ticket).toBe("paper-t1");
    expect(tracker.getOpen()).toHaveLength(1);
    tracker.updatePrice("XAUUSD", 3655);
    expect(tracker.getOpen()[0]?.profit).toBeCloseTo(100, 6);
    const closed = tracker.close("paper-t1", 3655, 5000);
    expect(closed?.journalTrade.pnl).toBeCloseTo(100, 6);
    expect(closed?.journalTrade.pnlR).toBeCloseTo(1, 6);
    expect(closed?.journalTrade.ruleId).toBe("rule-1");
  });

  it("restore 2 lan cung ticket -> idempotent, khong nhan doi", () => {
    const tracker = new PositionTracker(() => xauSpec());
    const open: Position = {
      ticket: "paper-t1",
      clientOrderId: "gp-1-1",
      symbol: "XAUUSD",
      side: "BUY",
      volume: 0.2,
      priceOpen: 3650,
      priceCurrent: 3650,
      stopLoss: 3645,
      takeProfit: 3660,
      profit: 0,
      magic: 20261130,
      isPaper: true,
      isExternal: false,
      openedAt: 1000,
      closedAt: null,
      updatedAt: 1000,
    };
    tracker.restorePosition(open);
    tracker.restorePosition({ ...open, priceCurrent: 3700 });
    expect(tracker.getOpen()).toHaveLength(1);
    expect(tracker.getOpen()[0]?.priceCurrent).toBe(3650);
  });

  it("restore vi the da dong -> throw", () => {
    const tracker = new PositionTracker(() => xauSpec());
    expect(() =>
      tracker.restorePosition({
        ticket: "paper-t1",
        clientOrderId: "gp-1-1",
        symbol: "XAUUSD",
        side: "BUY",
        volume: 0.2,
        priceOpen: 3650,
        priceCurrent: 3655,
        stopLoss: 3645,
        takeProfit: 3660,
        profit: 100,
        magic: 20261130,
        isPaper: true,
        isExternal: false,
        openedAt: 1000,
        closedAt: 5000,
        updatedAt: 5000,
      }),
    ).toThrow("đã đóng");
  });
});

/** XAUUSD dang ContractSpec (chi phi tien): tickSize 0,01, tickValue 1 USD. */
function xauContractSpec() {
  return {
    symbol: "XAUUSD",
    brokerSymbol: "XAUUSD",
    tickSize: 0.01,
    tickValue: 1,
    contractSize: 100,
    volumeMin: 0.01,
    volumeMax: 10,
    volumeStep: 0.01,
    quoteCurrency: "USD",
    accountCurrency: "USD",
    source: "preset" as const,
    verifiedByUser: false,
    fetchedAt: 0,
  };
}

describe("PositionTracker — V11-5 §8.1/§8.3 (paper close + followedPlan)", () => {
  it("TC-20 (muc tracker): slippage 0,10 + fee 5 USD -> fees = 7, pnl = gross - fees, exitPrice net", () => {
    const tracker = new PositionTracker(() => xauSpec());
    // Gia khop vao lenh 3650,10 — PaperBroker da cong slippage 0,10 vao
    // gia tin hieu 3650 (BUY tra cao hon). Lot 0,10, riskAmount 100.
    tracker.openFromFill(
      intent({ lot: 0.1, riskAmount: 100, entryPrice: 3650, fillPrice: 3650.1 }),
      { ticket: "paper-t1", fillPrice: 3650.1, filledAtMs: 2000 },
    );
    const out = tracker.close("paper-t1", 3660, 5000, {
      costModel: { spread: null, slippage: 0.1, feePerTrade: 5, version: "v11.5.0" },
      contractSpec: xauContractSpec(),
    });
    expect(out).not.toBeNull();
    const jt = out?.journalTrade;
    // Gia thoat net = 3660 - 0,10 = 3659,90; gross = (3659,90-3650,10)/0,01*0,10 = 98.
    expect(jt?.exitPrice).toBeCloseTo(3659.9, 9);
    expect(jt?.pnl).toBeCloseTo(93, 9); // 98 - fee 5.
    expect(jt?.fees).toBeCloseTo(7, 9); // slippage 2 + fee 5.
    expect(jt?.costs).toEqual({ spread: 0, slippage: 2, fee: 5 });
    expect(jt?.pnlR).toBeCloseTo(0.93, 9);
    // Khong co plan -> decisionId null, followedPlan null.
    expect(jt?.decisionId).toBeNull();
    expect(jt?.followedPlan).toBeNull();
  });

  it("khong truyen costs -> giu hanh vi cu (pnl gop, fees 0, exitPrice = gia truyen vao)", () => {
    const tracker = new PositionTracker(() => xauSpec());
    tracker.openFromFill(intent({ lot: 0.2 }), {
      ticket: "paper-t1",
      fillPrice: 3650,
      filledAtMs: 2000,
    });
    const out = tracker.close("paper-t1", 3652, 5000);
    expect(out?.journalTrade.pnl).toBeCloseTo(40, 9);
    expect(out?.journalTrade.fees).toBe(0);
    expect(out?.journalTrade.exitPrice).toBe(3652);
    expect(out?.journalTrade.costs).toBeNull();
  });

  it("§8.3: lenh tu plan + khop dung plan -> followedPlan true, decisionId duoc giu", () => {
    const tracker = new PositionTracker(() => xauSpec());
    tracker.openFromFill(
      intent({ lot: 0.1, decisionId: "dec-XAUUSD-1000-BUY", entryPrice: 3650 }),
      { ticket: "paper-t1", fillPrice: 3650, filledAtMs: 2000 },
      { entry: 3650, sl: 3645, tp1: 3660, size: 0.1 },
    );
    const out = tracker.close("paper-t1", 3660, 5000, {
      costModel: { spread: null, slippage: 0, feePerTrade: 0, version: "v11.5.0" },
      contractSpec: xauContractSpec(),
    });
    expect(out?.journalTrade.decisionId).toBe("dec-XAUUSD-1000-BUY");
    expect(out?.journalTrade.followedPlan).toBe(true);
    expect(out?.journalTrade.note).toBeNull();
  });

  it("§8.3: gia khop lech 0,8% so voi plan -> followedPlan false + ly do trong note", () => {
    const tracker = new PositionTracker(() => xauSpec());
    tracker.openFromFill(
      intent({ lot: 0.1, decisionId: "dec-XAUUSD-1000-BUY", entryPrice: 3679.2 }),
      { ticket: "paper-t1", fillPrice: 3679.2, filledAtMs: 2000 },
      { entry: 3650, sl: 3645, tp1: 3660, size: 0.1 },
    );
    const out = tracker.close("paper-t1", 3690, 5000, {
      costModel: { spread: null, slippage: 0, feePerTrade: 0, version: "v11.5.0" },
      contractSpec: xauContractSpec(),
    });
    expect(out?.journalTrade.followedPlan).toBe(false);
    expect(out?.journalTrade.note).toContain("0,8%");
  });

  it("restorePosition giu decisionId + plan de close() sau restart van tinh duoc followedPlan", () => {
    const tracker = new PositionTracker(() => xauSpec());
    tracker.restorePosition(
      {
        ticket: "paper-t1",
        clientOrderId: "gp-1-1",
        symbol: "XAUUSD",
        side: "BUY",
        volume: 0.1,
        priceOpen: 3650,
        priceCurrent: 3650,
        stopLoss: 3645,
        takeProfit: 3660,
        profit: 0,
        magic: 20261130,
        isPaper: true,
        isExternal: false,
        openedAt: 2000,
        closedAt: null,
        updatedAt: 2000,
      },
      {
        riskAmount: 100,
        isAdminTest: false,
        ruleId: "r1",
        decisionId: "dec-XAUUSD-1000-BUY",
        plan: { entry: 3650, sl: 3645, tp1: 3660, size: 0.1 },
      },
    );
    const out = tracker.close("paper-t1", 3660, 5000, {
      costModel: { spread: null, slippage: 0, feePerTrade: 0, version: "v11.5.0" },
      contractSpec: xauContractSpec(),
    });
    expect(out?.journalTrade.decisionId).toBe("dec-XAUUSD-1000-BUY");
    expect(out?.journalTrade.followedPlan).toBe(true);
  });
});
