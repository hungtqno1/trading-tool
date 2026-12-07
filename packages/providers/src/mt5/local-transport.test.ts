import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TransportOrder } from "@goldpulse/execution";
import { FakePort } from "./fake-port.js";
import {
  LocalTransport,
  Mt5NotConnectedError,
  Mt5SymbolNotFoundError,
  Mt5TimeoutError,
  type Mt5LateResponseDetail,
} from "./local-transport.js";
import type { Mt5Envelope, OrderResultPayload } from "./protocol.js";

const TOKEN = "tok-test-32byte-session";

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

/** EA gia lap: tra ORDER_RESULT theo retcode cau hinh (mac dinh 10009 DONE). */
function eaOrderResult(
  retcode: number,
  overrides: Partial<OrderResultPayload> = {},
): (req: Mt5Envelope) => Mt5Envelope | null {
  return (req) => {
    if (req.type !== "PLACE_ORDER") return null;
    const payload = req.payload as { clientOrderId: string; volume: number };
    return {
      protocol: 1,
      id: req.id,
      type: "ORDER_RESULT",
      auth: TOKEN,
      payload: {
        clientOrderId: payload.clientOrderId,
        retcode,
        retcodeText: `TRADE_RETCODE_${retcode}`,
        ticket: retcode === 10009 || retcode === 10010 ? "777001" : null,
        volume: retcode === 10010 ? 0.1 : payload.volume,
        price: 3650.2,
        bid: 3650.1,
        ask: 3650.3,
        comment: null,
        ...overrides,
      } satisfies OrderResultPayload,
    };
  };
}

describe("LocalTransport.send — map retcode §2.4", () => {
  it("10009 DONE -> FILLED (ticket/gia/volume/retcode that)", async () => {
    const port = new FakePort();
    port.autoRespond = eaOrderResult(10009);
    const transport = new LocalTransport(port, { authToken: TOKEN });
    const result = await transport.send(order());
    expect(result.status).toBe("FILLED");
    expect(result.ticket).toBe("777001");
    expect(result.fillPrice).toBe(3650.2);
    expect(result.volume).toBe(0.2);
    expect(result.retcode).toBe(10009);
    expect(result.reason).toBeNull();
    // Envelope gui di: protocol 1, id req-..., auth = token, comment = clientOrderId.
    const sent = JSON.parse(port.sentLines[0] as string) as Mt5Envelope;
    expect(sent.protocol).toBe(1);
    expect(sent.id).toMatch(/^req-/);
    expect(sent.type).toBe("PLACE_ORDER");
    expect(sent.auth).toBe(TOKEN);
    expect((sent.payload as { comment: string }).comment).toBe("gp-1-1");
    expect((sent.payload as { deviation: number }).deviation).toBe(10);
    expect((sent.payload as { magic: number }).magic).toBe(20261130);
    transport.dispose();
  });

  it("10010 DONE_PARTIAL -> PARTIALLY_FILLED, volume = phan da khop", async () => {
    const port = new FakePort();
    port.autoRespond = eaOrderResult(10010);
    const transport = new LocalTransport(port, { authToken: TOKEN });
    const result = await transport.send(order());
    expect(result.status).toBe("PARTIALLY_FILLED");
    expect(result.volume).toBe(0.1);
    expect(result.ticket).toBe("777001");
    expect(result.retcode).toBe(10010);
    transport.dispose();
  });

  it("10004 REQUOTE -> REJECTED (retcode + dien giai vi), volume 0", async () => {
    const port = new FakePort();
    port.autoRespond = eaOrderResult(10004, { comment: "Requote 2 pips" });
    const transport = new LocalTransport(port, { authToken: TOKEN });
    const result = await transport.send(order());
    expect(result.status).toBe("REJECTED");
    expect(result.volume).toBe(0);
    expect(result.retcode).toBe(10004);
    expect(result.reason).toContain("requote");
    expect(result.reason).toContain("Requote 2 pips");
    transport.dispose();
  });

  it("10011 ERROR / 10012 TIMEOUT -> UNKNOWN", async () => {
    for (const retcode of [10011, 10012]) {
      const port = new FakePort();
      port.autoRespond = eaOrderResult(retcode);
      const transport = new LocalTransport(port, { authToken: TOKEN });
      const result = await transport.send(order());
      expect(result.status).toBe("UNKNOWN");
      expect(result.retcode).toBe(retcode);
      transport.dispose();
    }
  });

  it("10019 NO_MONEY -> REJECTED (O-S3-5: so ma xac minh lai o PR B)", async () => {
    const port = new FakePort();
    port.autoRespond = eaOrderResult(10019);
    const transport = new LocalTransport(port, { authToken: TOKEN });
    const result = await transport.send(order());
    expect(result.status).toBe("REJECTED");
    expect(result.retcode).toBe(10019);
    transport.dispose();
  });

  it("ma la (19999) -> UNKNOWN (fail-safe)", async () => {
    const port = new FakePort();
    port.autoRespond = eaOrderResult(19999);
    const transport = new LocalTransport(port, { authToken: TOKEN });
    const result = await transport.send(order());
    expect(result.status).toBe("UNKNOWN");
    transport.dispose();
  });
});

describe("LocalTransport.send — idempotency (MT5-28, N)", () => {
  it("gui lai cung clientOrderId -> tra ket qua cu, chi gui broker 1 lan", async () => {
    const port = new FakePort();
    port.autoRespond = eaOrderResult(10009);
    const transport = new LocalTransport(port, { authToken: TOKEN });
    const first = await transport.send(order());
    const second = await transport.send(order({ entryPrice: 3700 }));
    expect(second).toEqual(first);
    expect(port.sentCount).toBe(1);
    transport.dispose();
  });

  it("2 lan gui DONG THOI cung clientOrderId -> chi 1 dong gui di", async () => {
    const port = new FakePort();
    port.autoRespond = eaOrderResult(10009);
    const transport = new LocalTransport(port, { authToken: TOKEN });
    const [a, b] = await Promise.all([transport.send(order()), transport.send(order())]);
    expect(a).toEqual(b);
    expect(port.sentCount).toBe(1);
    transport.dispose();
  });

  it("clientOrderId khac nhau -> gui rieng", async () => {
    const port = new FakePort();
    port.autoRespond = eaOrderResult(10009);
    const transport = new LocalTransport(port, { authToken: TOKEN });
    await transport.send(order({ clientOrderId: "gp-a-1" }));
    await transport.send(order({ clientOrderId: "gp-b-1" }));
    expect(port.sentCount).toBe(2);
    transport.dispose();
  });
});

describe("LocalTransport — timeout / mat ket noi", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("timeout 5s -> reject Mt5TimeoutError (service map thanh UNKNOWN), khong gui lai", async () => {
    const port = new FakePort();
    port.autoRespond = null; // EA im lang
    const transport = new LocalTransport(port, { authToken: TOKEN });
    const promise = transport.send(order());
    const assertion = expect(promise).rejects.toBeInstanceOf(Mt5TimeoutError);
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(port.sentCount).toBe(1);
    expect(transport.pendingCount).toBe(0);
    transport.dispose();
  });

  it("response ve sau timeout: bo qua + ghi diagnostic mt5-late-response", async () => {
    const port = new FakePort();
    port.autoRespond = null;
    const diagnostics: Array<{ kind: string; detail: Mt5LateResponseDetail }> = [];
    const transport = new LocalTransport(port, {
      authToken: TOKEN,
      onDiagnostic: (entry) => {
        diagnostics.push(entry);
      },
    });
    const promise = transport.send(order());
    const assertion = expect(promise).rejects.toBeInstanceOf(Mt5TimeoutError);
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    // EA tra muon 1s sau timeout (lay id tu dong da gui).
    await vi.advanceTimersByTimeAsync(1000);
    const sent = JSON.parse(port.sentLines[0] as string) as Mt5Envelope;
    port.emitLine(
      JSON.stringify({
        protocol: 1,
        id: sent.id,
        type: "ORDER_RESULT",
        auth: TOKEN,
        payload: {
          clientOrderId: "gp-1-1",
          retcode: 10009,
          retcodeText: "TRADE_RETCODE_DONE",
          ticket: "777001",
          volume: 0.2,
          price: 3650.2,
          bid: 3650.1,
          ask: 3650.3,
          comment: null,
        },
      }),
    );
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.kind).toBe("mt5-late-response");
    expect(diagnostics[0]?.detail.id).toBe(sent.id);
    expect(diagnostics[0]?.detail.clientOrderId).toBe("gp-1-1");
    expect(diagnostics[0]?.detail.retcode).toBe(10009);
    expect(diagnostics[0]?.detail.delayMs).toBe(1000);
    // Dong la khong co request doi -> khong diagnostic them.
    port.emitLine(
      JSON.stringify({
        protocol: 1,
        id: "req-khong-co",
        type: "ORDER_RESULT",
        auth: TOKEN,
        payload: { clientOrderId: "gp-x", retcode: 10009 },
      }),
    );
    expect(diagnostics).toHaveLength(1);
    transport.dispose();
  });

  it("EA chua noi -> reject Mt5NotConnectedError", async () => {
    const port = new FakePort();
    port.setConnected(false);
    const transport = new LocalTransport(port, { authToken: TOKEN });
    await expect(transport.send(order())).rejects.toBeInstanceOf(Mt5NotConnectedError);
    await expect(transport.getAccount()).rejects.toBeInstanceOf(Mt5NotConnectedError);
    transport.dispose();
  });

  it("timeout tuy chinh (opts.timeoutMs) duoc ton trong", async () => {
    const port = new FakePort();
    port.autoRespond = null;
    const transport = new LocalTransport(port, { authToken: TOKEN, timeoutMs: 3000 });
    const promise = transport.send(order());
    const assertion = expect(promise).rejects.toBeInstanceOf(Mt5TimeoutError);
    await vi.advanceTimersByTimeAsync(2999);
    expect(transport.pendingCount).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await assertion;
    transport.dispose();
  });
});

describe("LocalTransport — cac message khac (§2.2)", () => {
  function setup(dealsTruncated = false): { port: FakePort; transport: LocalTransport } {
    const port = new FakePort();
    port.autoRespond = (req) => {
      const payload = req.payload as Record<string, unknown>;
      const base = { protocol: 1 as const, id: req.id, auth: TOKEN };
      switch (req.type) {
        case "GET_SYMBOL_SPEC":
          return {
            ...base,
            type: "SYMBOL_SPEC",
            payload:
              payload["symbol"] === "XAUUSD.r"
                ? {
                    symbol: "XAUUSD.r",
                    found: true,
                    digits: 2,
                    point: 0.01,
                    tickSize: 0.01,
                    tickValue: 1,
                    tickValueProfit: 1,
                    tickValueLoss: 1,
                    contractSize: 100,
                    volumeMin: 0.01,
                    volumeMax: 100,
                    volumeStep: 0.01,
                    stopsLevel: 150,
                    freezeLevel: 0,
                    tradeMode: "FULL",
                    currencyBase: "XAU",
                    currencyProfit: "USD",
                    currencyMargin: "USD",
                  }
                : { symbol: payload["symbol"], found: false },
          };
        case "GET_SYMBOLS":
          return {
            ...base,
            type: "SYMBOLS",
            payload: { symbols: ["XAUUSD", "XAUUSD.r", "EURUSD"] },
          };
        case "GET_POSITIONS":
          return {
            ...base,
            type: "POSITIONS",
            payload: {
              positions: [
                {
                  ticket: "777001",
                  symbol: "XAUUSD.r",
                  type: "BUY",
                  volume: 0.2,
                  priceOpen: 3650,
                  priceCurrent: 3652,
                  sl: 3645,
                  tp: 3660,
                  profit: 40,
                  magic: 20261130,
                  comment: "gp-1-1",
                  time: 1796600000000,
                },
              ],
            },
          };
        case "GET_ACCOUNT":
          return {
            ...base,
            type: "ACCOUNT",
            payload: {
              login: 123456,
              server: "Demo-Server",
              balance: 10000,
              equity: 10040,
              margin: 365,
              freeMargin: 9675,
              profit: 40,
              currency: "USD",
              leverage: 100,
              tradeMode: 0,
            },
          };
        case "CLOSE_POSITION":
          return {
            ...base,
            type: "CLOSE_RESULT",
            payload: {
              ticket: "777001",
              retcode: 10009,
              retcodeText: "TRADE_RETCODE_DONE",
              closedVolume: 0.2,
              price: 3652,
            },
          };
        case "MODIFY_ORDER":
          return {
            ...base,
            type: "MODIFY_RESULT",
            payload: { ticket: "777001", retcode: 10009, retcodeText: "TRADE_RETCODE_DONE" },
          };
        case "GET_DEALS":
          return {
            ...base,
            type: "DEALS",
            payload: {
              truncated: dealsTruncated,
              deals: [
                {
                  ticket: "888001",
                  positionId: "777001",
                  symbol: "XAUUSD.r",
                  type: "BUY",
                  volume: 0.2,
                  price: 3650.2,
                  profit: 0,
                  magic: 20261130,
                  comment: "gp-1-1",
                  time: 1796600001000,
                },
              ],
            },
          };
        default:
          return null;
      }
    };
    const transport = new LocalTransport(port, { authToken: TOKEN });
    return { port, transport };
  }

  it("getSymbolSpec: found -> spec day du; khong thay -> Mt5SymbolNotFoundError", async () => {
    const { transport } = setup();
    const spec = await transport.getSymbolSpec("XAUUSD.r");
    expect(spec.digits).toBe(2);
    expect(spec.tickValue).toBe(1);
    expect(spec.contractSize).toBe(100);
    expect(spec.volumeStep).toBe(0.01);
    expect(spec.stopsLevel).toBe(150);
    await expect(transport.getSymbolSpec("XAUUSD")).rejects.toBeInstanceOf(Mt5SymbolNotFoundError);
    transport.dispose();
  });

  it("getSymbols: tra danh sach Market Watch", async () => {
    const { transport } = setup();
    expect(await transport.getSymbols()).toEqual(["XAUUSD", "XAUUSD.r", "EURUSD"]);
    transport.dispose();
  });

  it("getPositions / getAccount / closePosition / modifyOrder / getDeals", async () => {
    const { transport } = setup();
    const positions = await transport.getPositions(20261130);
    expect(positions).toHaveLength(1);
    expect(positions[0]?.ticket).toBe("777001");
    expect(positions[0]?.profit).toBe(40);
    const account = await transport.getAccount();
    expect(account.login).toBe(123456);
    expect(account.equity).toBe(10040);
    expect(account.tradeMode).toBe(0);
    const closed = await transport.closePosition("777001");
    expect(closed.retcode).toBe(10009);
    expect(closed.closedVolume).toBe(0.2);
    const modified = await transport.modifyOrder("777001", 3646, 3661);
    expect(modified.retcode).toBe(10009);
    const { deals, truncated } = await transport.getDeals(1796600000000, 1796600002000);
    expect(deals).toHaveLength(1);
    expect(deals[0]?.positionId).toBe("777001");
    expect(truncated).toBe(false);
    transport.dispose();
  });

  it("getDeals: truncated=true khi EA bao cua so con deal chua tra (lech PR B #4)", async () => {
    const { transport } = setup(true);
    const { deals, truncated } = await transport.getDeals(1796600000000, 1796600002000);
    expect(deals).toHaveLength(1);
    expect(truncated).toBe(true);
    transport.dispose();
  });

  it("getAccount: EA cu khong tra tradeMode -> null (chua biet, khong mac dinh demo)", async () => {
    const port = new FakePort();
    port.autoRespond = (req) => {
      if (req.type !== "GET_ACCOUNT") return null;
      return {
        protocol: 1,
        id: req.id,
        type: "ACCOUNT",
        auth: TOKEN,
        payload: {
          login: 123456,
          server: "Demo-Server",
          balance: 10000,
          equity: 10040,
          margin: 365,
          freeMargin: 9675,
          profit: 40,
          currency: "USD",
          leverage: 100,
        },
      };
    };
    const transport = new LocalTransport(port, { authToken: TOKEN });
    const account = await transport.getAccount();
    expect(account.tradeMode).toBeNull();
    transport.dispose();
  });

  it("getAccount: tradeMode la (3) -> null (fail-closed)", async () => {
    const port = new FakePort();
    port.autoRespond = (req) => {
      if (req.type !== "GET_ACCOUNT") return null;
      return {
        protocol: 1,
        id: req.id,
        type: "ACCOUNT",
        auth: TOKEN,
        payload: {
          login: 123456,
          server: "Demo-Server",
          balance: 10000,
          equity: 10040,
          margin: 365,
          freeMargin: 9675,
          profit: 40,
          currency: "USD",
          leverage: 100,
          tradeMode: 3,
        },
      };
    };
    const transport = new LocalTransport(port, { authToken: TOKEN });
    const account = await transport.getAccount();
    expect(account.tradeMode).toBeNull();
    transport.dispose();
  });

  it("setAuthToken: request sau doi token moi", async () => {
    const { port, transport } = setup();
    transport.setAuthToken("tok-moi");
    await transport.getSymbols();
    const sent = JSON.parse(port.sentLines[0] as string) as Mt5Envelope;
    expect(sent.auth).toBe("tok-moi");
    transport.dispose();
  });

  it("dong rac / dong khong phai JSON: bo qua, khong crash", async () => {
    const { port, transport } = setup();
    port.emitLine("khong phai json");
    port.emitLine(JSON.stringify({ protocol: 99, id: "x", type: "T", auth: "a", payload: {} }));
    expect(await transport.getSymbols()).toEqual(["XAUUSD", "XAUUSD.r", "EURUSD"]);
    transport.dispose();
  });
});
