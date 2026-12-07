import { describe, expect, it } from "vitest";
import { FakeTransport, type TransportOrder } from "./transports.js";

function order(overrides: Partial<TransportOrder> = {}): TransportOrder {
  return {
    clientOrderId: "gp-1-1",
    symbol: "XAUUSD",
    side: "BUY",
    volume: 0.2,
    entryPrice: 3650,
    stopLoss: 3645,
    takeProfit: 3660,
    magic: 20261130,
    ...overrides,
  };
}

describe("FakeTransport", () => {
  it("tra ket qua dinh san va ghi lai order da nhan", async () => {
    const transport = new FakeTransport({
      status: "FILLED",
      ticket: "paper-x",
      fillPrice: 3650.1,
      volume: 0.2,
      reason: null,
      retcode: null,
      retcodeText: null,
    });
    const result = await transport.send(order());
    expect(result).toEqual({
      status: "FILLED",
      ticket: "paper-x",
      fillPrice: 3650.1,
      volume: 0.2,
      reason: null,
      retcode: null,
      retcodeText: null,
    });
    expect(transport.sentOrders).toHaveLength(1);
    expect(transport.sentOrders[0]?.clientOrderId).toBe("gp-1-1");
  });

  it("ham resolve duoc goi theo tung order", async () => {
    const transport = new FakeTransport((o) => ({
      status: "FILLED",
      ticket: `t-${o.symbol}`,
      fillPrice: o.entryPrice,
      volume: o.volume,
      reason: null,
      retcode: null,
      retcodeText: null,
    }));
    const result = await transport.send(order({ symbol: "BTCUSDT", entryPrice: 97000 }));
    expect(result.ticket).toBe("t-BTCUSDT");
    expect(result.fillPrice).toBe(97000);
  });

  it("idempotency: gui lai cung clientOrderId tra ket qua cu, khong ghi them", async () => {
    let calls = 0;
    const transport = new FakeTransport(() => {
      calls += 1;
      return {
        status: "FILLED",
        ticket: "t-1",
        fillPrice: 3650,
        volume: 0.2,
        reason: null,
        retcode: null,
        retcodeText: null,
      };
    });
    const first = await transport.send(order());
    const second = await transport.send(order({ entryPrice: 3700 }));
    expect(second).toEqual(first);
    expect(calls).toBe(1);
    expect(transport.sentOrders).toHaveLength(1);
  });

  it("clientOrderId khac nhau duoc ghi rieng", async () => {
    const transport = new FakeTransport({
      status: "REJECTED",
      ticket: null,
      fillPrice: null,
      volume: 0,
      reason: "Nope",
      retcode: null,
      retcodeText: null,
    });
    await transport.send(order({ clientOrderId: "gp-a-1" }));
    await transport.send(order({ clientOrderId: "gp-b-1" }));
    expect(transport.sentOrders).toHaveLength(2);
  });
});
