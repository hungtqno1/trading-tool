import { describe, expect, it } from "vitest";
import { PaperBroker } from "./paper-broker.js";
import type { TransportOrder } from "./transports.js";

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

describe("PaperBroker", () => {
  it("BUY khop tai gia tick cuoi (slippage 0 mac dinh), ticket paper-<uuid>", async () => {
    const broker = new PaperBroker({ getLastPrice: () => 3650.12 });
    const result = await broker.send(order());
    expect(result.status).toBe("FILLED");
    expect(result.fillPrice).toBe(3650.12);
    expect(result.volume).toBe(0.2);
    expect(result.ticket).toMatch(/^paper-[0-9a-f-]{36}$/);
    expect(result.reason).toBeNull();
  });

  it("slippage: BUY cong them, SELL tru di", async () => {
    const broker = new PaperBroker({ getLastPrice: () => 3650, slippage: 0.05 });
    const buy = await broker.send(order({ clientOrderId: "gp-buy-1", side: "BUY" }));
    const sell = await broker.send(order({ clientOrderId: "gp-sell-1", side: "SELL" }));
    expect(buy.fillPrice).toBeCloseTo(3650.05, 10);
    expect(sell.fillPrice).toBeCloseTo(3649.95, 10);
  });

  it("khong co gia live -> REJECTED, volume 0, ly do tieng Viet", async () => {
    const broker = new PaperBroker({ getLastPrice: () => null });
    const result = await broker.send(order());
    expect(result).toEqual({
      status: "REJECTED",
      ticket: null,
      fillPrice: null,
      volume: 0,
      retcode: null,
      retcodeText: null,
      reason: "Không có giá live cho symbol",
    });
  });

  it("gia lay theo dung symbol duoc hoi", async () => {
    const seen: string[] = [];
    const broker = new PaperBroker({
      getLastPrice: (symbol) => {
        seen.push(symbol);
        return symbol === "BTCUSDT" ? 97000 : 3650;
      },
    });
    await broker.send(order({ symbol: "BTCUSDT", clientOrderId: "gp-btc-1" }));
    expect(seen).toEqual(["BTCUSDT"]);
  });

  it("idempotency: gui lai cung id tra ket qua cu, khong khop lan 2 (chi hoi gia 1 lan)", async () => {
    let priceCalls = 0;
    const broker = new PaperBroker({
      getLastPrice: () => {
        priceCalls += 1;
        return 3650;
      },
    });
    const first = await broker.send(order());
    const second = await broker.send(order());
    expect(second).toEqual(first);
    expect(priceCalls).toBe(1);
  });

  it("REJECTED cung duoc nho (idempotency) — gui lai khong hoi gia nua", async () => {
    let priceCalls = 0;
    const broker = new PaperBroker({
      getLastPrice: () => {
        priceCalls += 1;
        return null;
      },
    });
    const first = await broker.send(order());
    const second = await broker.send(order());
    expect(second).toEqual(first);
    expect(first.status).toBe("REJECTED");
    expect(priceCalls).toBe(1);
  });
});
