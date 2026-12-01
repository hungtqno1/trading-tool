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
    });
    const router = new OrderRouter({ paperTransport: transport });
    const result = await router.send(intent({ mode: "LIVE", isPaper: false }));
    expect(result).toEqual({
      status: "REJECTED",
      ticket: null,
      fillPrice: null,
      volume: 0,
      reason: "Chưa hỗ trợ đặt lệnh Live ở GD8 — chỉ Paper.",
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
      }),
    });
    await expect(router.send(intent({ lot: null }))).rejects.toThrow("lot chưa có");
  });
});
