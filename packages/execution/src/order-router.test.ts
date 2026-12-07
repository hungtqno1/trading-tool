import { describe, expect, it } from "vitest";
import { OrderRouter } from "./order-router.js";
import { FakeTransport } from "./transports.js";
import type { ExecutionIntent } from "./types.js";

function intent(overrides: Partial<ExecutionIntent> = {}): ExecutionIntent {
  return {
    id: "gp-1-1",
    ruleId: "r1",
    alertEventId: null,
    symbol: "XAUUSD",
    side: "BUY",
    mode: "PAPER",
    state: "SENDING",
    entryPrice: 3650,
    stopLoss: 3645,
    takeProfit: 3660,
    lot: 0.2,
    riskAmount: 100,
    riskPct: 0.01,
    retcode: null,
    brokerTicket: null,
    fillPrice: null,
    rejectCode: null,
    rejectReason: null,
    isPaper: true,
    isAdminTest: false,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe("OrderRouter", () => {
  it("PAPER tu SENDING -> goi paperTransport voi dung tham so + magic", async () => {
    const transport = new FakeTransport({
      status: "FILLED",
      ticket: "paper-x",
      fillPrice: 3650.1,
      volume: 0.2,
      reason: null,
      retcode: null,
      retcodeText: null,
    });
    const router = new OrderRouter({ paperTransport: transport });
    const result = await router.send(intent());
    expect(result.status).toBe("FILLED");
    expect(transport.sentOrders).toHaveLength(1);
    expect(transport.sentOrders[0]).toMatchObject({
      clientOrderId: "gp-1-1",
      symbol: "XAUUSD",
      side: "BUY",
      volume: 0.2,
      entryPrice: 3650,
      magic: 20261130,
    });
  });

  it("LIVE -> REJECTED sach, KHONG goi transport (GD8 chua co live)", async () => {
    const transport = new FakeTransport({
      status: "FILLED",
      ticket: "paper-x",
      fillPrice: 3650,
      volume: 0.2,
      reason: null,
      retcode: null,
      retcodeText: null,
    });
    const router = new OrderRouter({ paperTransport: transport });
    const result = await router.send(intent({ mode: "LIVE", isPaper: false }));
    expect(result).toEqual({
      status: "REJECTED",
      ticket: null,
      fillPrice: null,
      volume: 0,
      reason: "Chưa hỗ trợ đặt lệnh Live ở GD8 — chỉ Paper.",
      retcode: null,
      retcodeText: null,
    });
    expect(transport.sentOrders).toHaveLength(0);
  });

  it("state khac SENDING -> throw (chi gui tu SENDING sau xac nhan)", async () => {
    const router = new OrderRouter({
      paperTransport: new FakeTransport({
        status: "FILLED",
        ticket: "t",
        fillPrice: 1,
        volume: 0.2,
        reason: null,
        retcode: null,
        retcodeText: null,
      }),
    });
    await expect(router.send(intent({ state: "AWAITING_CONFIRM" }))).rejects.toThrow("SENDING");
    await expect(router.send(intent({ state: "DRAFT" }))).rejects.toThrow("SENDING");
  });

  it("lot null -> throw (khong gui lenh khong co khoi luong)", async () => {
    const router = new OrderRouter({
      paperTransport: new FakeTransport({
        status: "FILLED",
        ticket: "t",
        fillPrice: 1,
        volume: 0,
        reason: null,
        retcode: null,
        retcodeText: null,
      }),
    });
    await expect(router.send(intent({ lot: null }))).rejects.toThrow("lot chưa có");
  });

  it("LIVE + liveTransport -> goi liveTransport (khong goi paperTransport)", async () => {
    const paper = new FakeTransport({
      status: "FILLED",
      ticket: "paper-x",
      fillPrice: 3650,
      volume: 0.2,
      reason: null,
      retcode: null,
      retcodeText: null,
    });
    const live = new FakeTransport({
      status: "FILLED",
      ticket: "broker-123",
      fillPrice: 3650.2,
      volume: 0.2,
      reason: null,
      retcode: 10009,
      retcodeText: "TRADE_RETCODE_DONE",
    });
    const router = new OrderRouter({ paperTransport: paper, liveTransport: live });
    const result = await router.send(intent({ mode: "LIVE", isPaper: false }));
    expect(result.status).toBe("FILLED");
    expect(result.ticket).toBe("broker-123");
    expect(result.retcode).toBe(10009);
    expect(live.sentOrders).toHaveLength(1);
    expect(live.sentOrders[0]).toMatchObject({
      clientOrderId: "gp-1-1",
      symbol: "XAUUSD",
      magic: 20261130,
    });
    expect(paper.sentOrders).toHaveLength(0);
  });

  it("MT5-09: PAPER khong bao gio goi liveTransport (spy 0 lan)", async () => {
    const paper = new FakeTransport({
      status: "FILLED",
      ticket: "paper-x",
      fillPrice: 3650,
      volume: 0.2,
      reason: null,
      retcode: null,
      retcodeText: null,
    });
    const live = new FakeTransport({
      status: "FILLED",
      ticket: "broker-123",
      fillPrice: 3650,
      volume: 0.2,
      reason: null,
      retcode: 10009,
      retcodeText: "TRADE_RETCODE_DONE",
    });
    const router = new OrderRouter({ paperTransport: paper, liveTransport: live });
    await router.send(intent());
    await router.send(intent({ id: "gp-2-2" }));
    expect(paper.sentOrders).toHaveLength(2);
    expect(live.sentOrders).toHaveLength(0);
  });

  it("S3 §3.2 (PR C): LIVE + brokerSymbol -> liveTransport nhan symbol broker da map (khong phai symbol GoldPulse)", async () => {
    const live = new FakeTransport({
      status: "FILLED",
      ticket: "broker-123",
      fillPrice: 3650.2,
      volume: 0.2,
      reason: null,
      retcode: 10009,
      retcodeText: "TRADE_RETCODE_DONE",
    });
    const router = new OrderRouter({
      paperTransport: new FakeTransport({
        status: "FILLED",
        ticket: "t",
        fillPrice: 1,
        volume: 0.2,
        reason: null,
        retcode: null,
        retcodeText: null,
      }),
      liveTransport: live,
    });
    await router.send(intent({ mode: "LIVE", isPaper: false }), "XAUUSD.r");
    expect(live.sentOrders).toHaveLength(1);
    expect(live.sentOrders[0]?.symbol).toBe("XAUUSD.r");
  });

  it("S3 §3.2 (PR C): LIVE khong truyen brokerSymbol -> dung intent.symbol; PAPER bo qua brokerSymbol", async () => {
    const paper = new FakeTransport({
      status: "FILLED",
      ticket: "paper-x",
      fillPrice: 3650,
      volume: 0.2,
      reason: null,
      retcode: null,
      retcodeText: null,
    });
    const live = new FakeTransport({
      status: "FILLED",
      ticket: "broker-123",
      fillPrice: 3650,
      volume: 0.2,
      reason: null,
      retcode: 10009,
      retcodeText: "TRADE_RETCODE_DONE",
    });
    const router = new OrderRouter({ paperTransport: paper, liveTransport: live });
    await router.send(intent({ mode: "LIVE", isPaper: false }));
    expect(live.sentOrders[0]?.symbol).toBe("XAUUSD");
    await router.send(intent(), "XAUUSD.r");
    expect(paper.sentOrders[0]?.symbol).toBe("XAUUSD");
    expect(live.sentOrders).toHaveLength(1);
  });

  it("LIVE + liveTransport: lot null -> throw truoc khi goi liveTransport", async () => {
    const live = new FakeTransport({
      status: "FILLED",
      ticket: "broker-123",
      fillPrice: 3650,
      volume: 0.2,
      reason: null,
      retcode: 10009,
      retcodeText: "TRADE_RETCODE_DONE",
    });
    const router = new OrderRouter({
      paperTransport: new FakeTransport({
        status: "FILLED",
        ticket: "t",
        fillPrice: 1,
        volume: 0.2,
        reason: null,
        retcode: null,
        retcodeText: null,
      }),
      liveTransport: live,
    });
    await expect(router.send(intent({ mode: "LIVE", isPaper: false, lot: null }))).rejects.toThrow(
      "lot chưa có",
    );
    expect(live.sentOrders).toHaveLength(0);
  });
});
